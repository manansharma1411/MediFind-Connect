"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { SuperAdminLayout } from "@/components/layout/SuperAdminLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import {
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@/components/ui/Table";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/States";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import {
  createAdminMedicine,
  listAdminMedicines,
  updateAdminMedicine,
} from "@/services/adminVerificationService";
import {
  formatBrandAliasesInput,
  getAdminDataStatusBadge,
  parseBrandAliasesInput,
} from "@/lib/adminVerificationUtils";
import type {
  AdminDosageForm,
  AdminMedicinePayload,
  AdminMedicineRecord,
  AdminStorageCondition,
} from "@/types/adminVerification";
import type { PaginationMeta } from "@/types/aiIntelligence";
import type { ApiError } from "@/types/api";

const PAGE_SIZE = 20;

const DOSAGE_FORM_OPTIONS: Array<{ value: AdminDosageForm; label: string }> = [
  { value: "Tablet", label: "Tablet" },
  { value: "Capsule", label: "Capsule" },
  { value: "Syrup", label: "Syrup" },
  { value: "Injection", label: "Injection" },
  { value: "Ointment", label: "Ointment" },
  { value: "Inhaler", label: "Inhaler" },
  { value: "Drops", label: "Drops" },
  { value: "Other", label: "Other" },
];

const STORAGE_OPTIONS: Array<{ value: AdminStorageCondition; label: string }> =
  [
    { value: "Ambient", label: "Ambient" },
    { value: "Refrigerated (2-8C)", label: "Refrigerated (2-8C)" },
    { value: "Cold Storage", label: "Cold Storage" },
    { value: "Controlled Substance", label: "Controlled Substance" },
  ];

interface MedicineFormState {
  displayName: string;
  genericName: string;
  therapeuticClass: string;
  dosageForm: AdminDosageForm;
  strength: string;
  packSize: string;
  storageCondition: AdminStorageCondition;
  isPrescriptionRequired: boolean;
  isActive: boolean;
  brandAliasesText: string;
}

const EMPTY_FORM: MedicineFormState = {
  displayName: "",
  genericName: "",
  therapeuticClass: "",
  dosageForm: "Tablet",
  strength: "",
  packSize: "Standard Pack",
  storageCondition: "Ambient",
  isPrescriptionRequired: false,
  isActive: true,
  brandAliasesText: "",
};

export default function AdminMedicinesPage() {
  const { session, logout } = usePharmacyAuth();
  const [items, setItems] = useState<AdminMedicineRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });

  const [search, setSearch] = useState("");
  const [dosageForm, setDosageForm] = useState<AdminDosageForm | "ALL">("ALL");
  const [status, setStatus] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [sortBy, setSortBy] = useState<
    "displayName" | "genericName" | "createdAt" | "updatedAt"
  >("displayName");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingMedicine, setEditingMedicine] =
    useState<AdminMedicineRecord | null>(null);
  const [form, setForm] = useState<MedicineFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [toast, setToast] = useState<{
    variant: "success" | "warning" | "info";
    title: string;
    description: string;
  } | null>(null);

  const loadMedicines = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await listAdminMedicines(
          session,
          {
            search,
            dosageForm,
            status,
            sortBy,
            sortOrder,
            page,
            limit: PAGE_SIZE,
          },
          signal
        );
        if (signal?.aborted) return;
        setItems(res.items);
        setPagination(res.pagination);
        setError(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED") return;
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setError(
          apiErr.message || "Unable to load canonical medicines from backend."
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [session, search, dosageForm, status, sortBy, sortOrder, page, logout]
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadMedicines(controller.signal));
    return () => controller.abort();
  }, [loadMedicines]);

  const openCreateModal = () => {
    setEditingMedicine(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalMode("create");
  };

  const openEditModal = (med: AdminMedicineRecord) => {
    setEditingMedicine(med);
    setForm({
      displayName: med.displayName,
      genericName: med.genericName,
      therapeuticClass: med.therapeuticClass ?? "",
      dosageForm: med.dosageForm,
      strength: med.strength,
      packSize: med.packSize,
      storageCondition: med.storageCondition,
      isPrescriptionRequired: med.isPrescriptionRequired,
      isActive: med.isActive,
      brandAliasesText: formatBrandAliasesInput(med.brandAliases),
    });
    setFormError(null);
    setModalMode("edit");
  };

  const handleSaveMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !modalMode) return;

    if (form.displayName.trim().length < 2) {
      setFormError("Display name must be at least 2 characters.");
      return;
    }
    if (form.genericName.trim().length < 2) {
      setFormError("Generic name must be at least 2 characters.");
      return;
    }
    if (!form.strength.trim()) {
      setFormError("Strength is required (e.g. 650mg).");
      return;
    }
    if (!form.packSize.trim()) {
      setFormError("Pack size is required.");
      return;
    }

    const payload: AdminMedicinePayload = {
      displayName: form.displayName.trim(),
      genericName: form.genericName.trim(),
      therapeuticClass: form.therapeuticClass.trim() || null,
      dosageForm: form.dosageForm,
      strength: form.strength.trim(),
      packSize: form.packSize.trim(),
      storageCondition: form.storageCondition,
      isPrescriptionRequired: form.isPrescriptionRequired,
      isActive: form.isActive,
      brandAliases: parseBrandAliasesInput(form.brandAliasesText),
    };

    setIsSaving(true);
    setFormError(null);
    try {
      if (modalMode === "create") {
        const created = await createAdminMedicine(session, payload);
        setToast({
          variant: "success",
          title: "Medicine Created",
          description: `${created.displayName} has been added to the Master Medicine Catalog.`,
        });
      } else if (modalMode === "edit" && editingMedicine) {
        const updated = await updateAdminMedicine(
          session,
          editingMedicine.id,
          payload
        );
        setToast({
          variant: "success",
          title: "Medicine Updated",
          description: `${updated.displayName} has been updated.`,
        });
      }
      setModalMode(null);
      setEditingMedicine(null);
      await loadMedicines();
    } catch (err) {
      const apiErr = err as Partial<ApiError>;
      if (apiErr.status === 401) {
        logout();
        return;
      }
      setFormError(apiErr.message || "Unable to save medicine record.");
    } finally {
      setIsSaving(false);
    }
  };

  const statusBadge = getAdminDataStatusBadge({
    isLoading,
    error,
    source: error ? "unavailable" : "live",
    itemCount: items.length,
  });

  const currentPage = pagination.page ?? page;
  const totalPages = Math.max(1, pagination.totalPages ?? 1);
  const totalRecords = pagination.total ?? items.length;

  return (
    <SuperAdminLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Medicines" },
        ]}
        title="Master Medicine Catalog"
        description="Curate canonical medicine records, generic mappings, and brand aliases across the platform."
        badge={
          <Badge variant={statusBadge.variant} dot>
            {statusBadge.label}
          </Badge>
        }
        actions={
          <Button
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={openCreateModal}
          >
            Add Medicine
          </Button>
        }
      />

      {toast && (
        <Toast
          variant={toast.variant}
          title={toast.title}
          description={toast.description}
          onDismiss={() => setToast(null)}
        />
      )}

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="lg:col-span-2">
            <SearchInput
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              onClear={() => {
                setSearch("");
                setPage(1);
              }}
              placeholder="Search display name, generic name, or brand..."
            />
          </div>
          <Select
            label="Dosage Form"
            value={dosageForm}
            onChange={(e) => {
              setDosageForm(e.target.value as AdminDosageForm | "ALL");
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Forms" },
              ...DOSAGE_FORM_OPTIONS,
            ]}
          />
          <Select
            label="Catalog Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as "ALL" | "ACTIVE" | "INACTIVE");
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Statuses" },
              { value: "ACTIVE", label: "Active" },
              { value: "INACTIVE", label: "Inactive" },
            ]}
          />
          <Select
            label="Sort By"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, order] = e.target.value.split(":") as [
                "displayName" | "genericName" | "createdAt" | "updatedAt",
                "asc" | "desc",
              ];
              setSortBy(field);
              setSortOrder(order);
              setPage(1);
            }}
            options={[
              { value: "displayName:asc", label: "Name (A–Z)" },
              { value: "displayName:desc", label: "Name (Z–A)" },
              { value: "genericName:asc", label: "Generic (A–Z)" },
              { value: "createdAt:desc", label: "Newest Added" },
              { value: "updatedAt:desc", label: "Recently Updated" },
            ]}
          />
        </CardContent>
      </Card>

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState
          title="API Unavailable"
          description={error}
          actionLabel="Retry"
          onAction={() => {
            setIsLoading(true);
            void loadMedicines();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Records"
          description="No canonical medicines match your current search or filter criteria."
          actionLabel="Add Medicine"
          onAction={openCreateModal}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Canonical Medicine Registry ({totalRecords})
            </CardTitle>
            <CardDescription>
              Live catalog records from GET /api/v1/admin/medicines
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <TableContainer>
              <TableHead>
                <tr>
                  <TableHeaderCell>Medicine</TableHeaderCell>
                  <TableHeaderCell>Generic Mapping</TableHeaderCell>
                  <TableHeaderCell>Form & Strength</TableHeaderCell>
                  <TableHeaderCell>Brand Aliases</TableHeaderCell>
                  <TableHeaderCell>Schedule</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Actions</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {items.map((med) => (
                  <TableRow key={med.id}>
                    <TableCell>
                      <p className="font-semibold text-slate-900">
                        {med.displayName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {med.therapeuticClass ?? med.packSize}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs text-slate-700">
                      {med.genericName}
                    </TableCell>
                    <TableCell className="text-xs text-slate-700">
                      {med.dosageForm} · {med.strength}
                    </TableCell>
                    <TableCell>
                      {med.brandAliases.length === 0 ? (
                        <span className="text-xs text-slate-400">None</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {med.brandAliases.slice(0, 3).map((alias) => (
                            <Badge key={alias.id} variant="neutral">
                              {alias.brandName}
                            </Badge>
                          ))}
                          {med.brandAliases.length > 3 && (
                            <Badge variant="info">
                              +{med.brandAliases.length - 3}
                            </Badge>
                          )}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          med.isPrescriptionRequired ? "warning" : "neutral"
                        }
                      >
                        {med.isPrescriptionRequired ? "Rx" : "OTC"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={med.isActive ? "success" : "error"}>
                        {med.isActive ? "ACTIVE" : "INACTIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Pencil className="w-3.5 h-3.5" />}
                        onClick={() => openEditModal(med)}
                      >
                        Edit
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </tbody>
            </TableContainer>

            <div className="flex items-center justify-between text-xs text-slate-600 pt-2">
              <span>
                Page {currentPage} of {totalPages} ({totalRecords} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Modal
        isOpen={Boolean(modalMode)}
        onClose={() => !isSaving && setModalMode(null)}
        title={
          modalMode === "create"
            ? "Add Canonical Medicine"
            : `Edit Medicine — ${editingMedicine?.displayName ?? ""}`
        }
        description="Canonical definitions and brand aliases apply across patient search and pharmacy inventory."
        size="lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={() => setModalMode(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="admin-medicine-form"
              isLoading={isSaving}
            >
              {modalMode === "create" ? "Create Medicine" : "Save Changes"}
            </Button>
          </>
        }
      >
        <form
          id="admin-medicine-form"
          onSubmit={handleSaveMedicine}
          className="space-y-4"
        >
          {formError && (
            <Toast
              variant="warning"
              title="Unable to Save Medicine"
              description={formError}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Display / Canonical Name"
              value={form.displayName}
              onChange={(e) =>
                setForm({ ...form, displayName: e.target.value })
              }
              placeholder="e.g. Paracetamol 650mg Tablet"
              required
            />
            <Input
              label="Generic Name"
              value={form.genericName}
              onChange={(e) =>
                setForm({ ...form, genericName: e.target.value })
              }
              placeholder="e.g. Paracetamol"
              required
            />
            <Input
              label="Strength"
              value={form.strength}
              onChange={(e) => setForm({ ...form, strength: e.target.value })}
              placeholder="e.g. 650mg"
              required
            />
            <Select
              label="Dosage Form"
              value={form.dosageForm}
              onChange={(e) =>
                setForm({
                  ...form,
                  dosageForm: e.target.value as AdminDosageForm,
                })
              }
              options={DOSAGE_FORM_OPTIONS}
            />
            <Input
              label="Pack Size"
              value={form.packSize}
              onChange={(e) => setForm({ ...form, packSize: e.target.value })}
              placeholder="e.g. Strip of 15"
              required
            />
            <Input
              label="Therapeutic Class (Optional)"
              value={form.therapeuticClass}
              onChange={(e) =>
                setForm({ ...form, therapeuticClass: e.target.value })
              }
              placeholder="e.g. Analgesic / Antipyretic"
            />
            <Select
              label="Storage Condition"
              value={form.storageCondition}
              onChange={(e) =>
                setForm({
                  ...form,
                  storageCondition: e.target.value as AdminStorageCondition,
                })
              }
              options={STORAGE_OPTIONS}
            />
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isPrescriptionRequired}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      isPrescriptionRequired: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>Prescription Required (Rx)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.checked })
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>Active in Catalog</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="brand-aliases"
              className="block text-sm font-semibold text-slate-700"
            >
              Brand Aliases (one per line: Brand Name or Brand Name |
              Manufacturer)
            </label>
            <textarea
              id="brand-aliases"
              rows={3}
              value={form.brandAliasesText}
              onChange={(e) =>
                setForm({ ...form, brandAliasesText: e.target.value })
              }
              placeholder={"Dolo 650 | Micro Labs\nCalpol 650 | GSK"}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </form>
      </Modal>
    </SuperAdminLayout>
  );
}
