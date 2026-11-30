"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { PharmacyPortalLayout } from "@/components/layout/PharmacyPortalLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/SearchInput";
import { Select } from "@/components/ui/Select";
import { Toast } from "@/components/ui/Toast";
import { EmptyState, ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { DemoNoticeBanner } from "@/components/shared/DemoNoticeBanner";
import { TransferStatusBadge } from "@/components/collaboration/TransferStatusBadge";
import { TransferActionModal } from "@/components/collaboration/TransferActionModal";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import {
  approveTransfer,
  cancelTransfer,
  dispatchTransfer,
  listTransfers,
  rejectTransfer,
  type CollaborationPagination,
} from "@/services/collaborationService";
import {
  getPermittedActionsForTransfer,
  resolveTransferActorRole,
} from "@/lib/collaborationUtils";
import type {
  TransferAction,
  TransferRequest,
  TransferStatus,
} from "@/types/collaboration";
import type { ApiError } from "@/types/api";
import { cn } from "@/lib/cn";

const PAGE_SIZE = 20;

export default function IncomingRequestsPage() {
  const { session, logout } = usePharmacyAuth();
  const [transfers, setTransfers] = useState<TransferRequest[]>([]);
  const [pagination, setPagination] = useState<CollaborationPagination>({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [source, setSource] = useState<"live" | "preview" | "unavailable">(
    "unavailable"
  );
  const [notice, setNotice] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const [statusFilter, setStatusFilter] = useState<TransferStatus | "ALL">(
    "ALL"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const [modalState, setModalState] = useState<{
    transfer: TransferRequest | null;
    action: TransferAction | null;
  }>({ transfer: null, action: null });
  const [isMutating, setIsMutating] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: "success" | "warning";
    title: string;
    message: string;
  } | null>(null);

  const fetchIncoming = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await listTransfers(
          session,
          {
            direction: "incoming",
            ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
            page,
            limit: PAGE_SIZE,
          },
          signal
        );
        if (signal?.aborted) return;
        setTransfers(res.data ?? []);
        setPagination(
          res.pagination ?? {
            page,
            limit: PAGE_SIZE,
            total: res.data?.length ?? 0,
            totalPages: (res.data?.length ?? 0) > 0 ? 1 : 0,
          }
        );
        setSource(res.source);
        setNotice(res.notice);
        setError(null);
        setErrorStatus(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED" || signal?.aborted) return;
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setTransfers([]);
        setErrorStatus(apiErr.status ?? null);
        if (apiErr.status === 403) {
          setError(
            apiErr.message ||
              "Your account lacks pharmacy access or staff membership to view incoming transfer requests."
          );
        } else if (apiErr.status === 404) {
          setError(
            apiErr.message || "Incoming transfer resource was not found."
          );
        } else {
          setError(
            apiErr.message || "Failed to load incoming transfer requests."
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [session, logout, statusFilter, page]
  );

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return fetchIncoming(controller.signal);
      }
      return undefined;
    });
    return () => controller.abort();
  }, [session, fetchIncoming]);

  const handleRetry = useCallback(() => {
    if (!session || isRefreshing) return;
    setIsRefreshing(true);
    void fetchIncoming();
  }, [session, isRefreshing, fetchIncoming]);

  const handleConfirmAction = async (payload: {
    action: TransferAction;
    reason?: string;
    quantity?: number;
    dispatchReference?: string;
  }) => {
    if (!session || !modalState.transfer || isMutating) return;
    const tr = modalState.transfer;

    setIsMutating(true);
    setFeedback(null);

    try {
      if (payload.action === "approve") {
        await approveTransfer(session, tr.id, payload.quantity);
      } else if (payload.action === "reject") {
        await rejectTransfer(session, tr.id, payload.reason ?? "");
      } else if (payload.action === "dispatch") {
        await dispatchTransfer(session, tr.id, payload.dispatchReference);
      } else if (payload.action === "cancel") {
        await cancelTransfer(session, tr.id, payload.reason ?? "");
      }

      setModalState({ transfer: null, action: null });
      setFeedback({
        variant: "success",
        title: "Transfer Updated",
        message: `${tr.transferCode} updated cleanly.`,
      });
      await fetchIncoming();
    } catch (err) {
      const apiErr = err as Partial<ApiError>;
      if (apiErr.status === 401) {
        logout();
        return;
      }
      setModalState({ transfer: null, action: null });
      const title =
        apiErr.status === 403
          ? "Permission Denied (403)"
          : apiErr.status === 404
            ? "Transfer Not Found (404)"
            : apiErr.code === "INSUFFICIENT_STOCK"
              ? "Insufficient Stock"
              : apiErr.status === 409 ||
                  apiErr.code === "INVALID_STATE_TRANSITION"
                ? "Invalid State Transition (409)"
                : "Action Failed";

      setFeedback({
        variant: "warning",
        title,
        message: apiErr.message || "Unable to update transfer status.",
      });
    } finally {
      setIsMutating(false);
    }
  };

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return transfers;
    return transfers.filter(
      (tr) =>
        tr.transferCode.toLowerCase().includes(q) ||
        tr.medicineName.toLowerCase().includes(q) ||
        tr.requestingPharmacyName.toLowerCase().includes(q) ||
        (tr.notes ?? "").toLowerCase().includes(q)
    );
  }, [transfers, searchQuery]);

  const totalPages = Math.max(1, pagination.totalPages || 1);

  return (
    <PharmacyPortalLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Home", href: "/" },
          { label: "Collaboration", href: "/collaboration" },
          { label: "Incoming Requests" },
        ]}
        title="Incoming Transfer Requests"
        description="Review stock requisitions from partner pharmacies, approve or reject requests, and mark approved items as dispatched."
        badge={
          source === "live" ? (
            <Badge variant="success" dot>
              Live API
            </Badge>
          ) : source === "preview" ? (
            <Badge variant="warning" dot>
              UI Preview Data
            </Badge>
          ) : undefined
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleRetry}
            disabled={isLoading || isRefreshing}
          >
            <RefreshCw
              className={cn(
                "w-3.5 h-3.5 mr-1.5",
                isRefreshing && "animate-spin"
              )}
            />
            Refresh
          </Button>
        }
      />

      {notice && (
        <DemoNoticeBanner
          title={source === "preview" ? "Preview Mode" : "Notice"}
          description={notice}
        />
      )}

      {feedback && (
        <Toast
          variant={feedback.variant}
          title={feedback.title}
          description={feedback.message}
        />
      )}

      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-3">
          <SearchInput
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery("")}
            placeholder="Search by code, medicine, requesting pharmacy, or reason..."
            aria-label="Search incoming transfers"
          />
          <div className="w-full sm:w-52 shrink-0">
            <Select
              aria-label="Filter by transfer status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as TransferStatus | "ALL");
                setPage(1);
              }}
              options={[
                { value: "ALL", label: "All Statuses" },
                { value: "REQUESTED", label: "Requested" },
                { value: "APPROVED", label: "Approved" },
                { value: "DISPATCHED", label: "Dispatched" },
                { value: "RECEIVED", label: "Received" },
                { value: "REJECTED", label: "Rejected" },
                { value: "CANCELLED", label: "Cancelled" },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState
          title={
            errorStatus === 403
              ? "Pharmacy Access Denied (403)"
              : errorStatus === 404
                ? "Incoming Transfers Not Found (404)"
                : "Unable to load incoming requests"
          }
          description={error}
          actionLabel={errorStatus === 403 ? undefined : "Retry"}
          onAction={errorStatus === 403 ? undefined : handleRetry}
        />
      ) : transfers.length === 0 ? (
        <EmptyState
          title="No incoming transfer requests"
          description={
            statusFilter !== "ALL"
              ? "No incoming transfer requests match the selected status."
              : "Partner pharmacy stock requests directed to your store will appear here."
          }
          actionLabel={statusFilter !== "ALL" ? "Show All Statuses" : undefined}
          onAction={
            statusFilter !== "ALL"
              ? () => {
                  setStatusFilter("ALL");
                  setPage(1);
                }
              : undefined
          }
        />
      ) : filteredTransfers.length === 0 ? (
        <EmptyState
          title="No matching incoming requests"
          description="Try clearing your search query."
          actionLabel="Clear Search"
          onAction={() => setSearchQuery("")}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTransfers.map((tr) => {
              const role = session
                ? resolveTransferActorRole(tr, session.pharmacyId, session.role)
                : null;
              const actions = getPermittedActionsForTransfer(tr.status, role);

              return (
                <Card key={tr.id} className="flex flex-col justify-between">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] font-semibold text-slate-400">
                          {tr.transferCode} •{" "}
                          {new Date(tr.createdAt).toLocaleDateString()}
                        </span>
                        <CardTitle className="mt-1 text-base">
                          {tr.medicineName}
                        </CardTitle>
                        <CardDescription>
                          Requested by{" "}
                          <strong className="text-slate-700">
                            {tr.requestingPharmacyName}
                          </strong>
                        </CardDescription>
                      </div>
                      <TransferStatusBadge status={tr.status} />
                    </div>
                  </CardHeader>

                  <CardContent className="pt-0 text-xs space-y-2">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-500">
                          Requested Quantity
                        </span>
                        <strong className="font-mono text-teal-700">
                          {tr.quantityRequested} units
                        </strong>
                      </div>
                      {tr.quantityApproved !== null && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">
                            Approved Quantity
                          </span>
                          <strong className="font-mono text-slate-800">
                            {tr.quantityApproved} units
                          </strong>
                        </div>
                      )}
                      {tr.dispatchReference && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">
                            Dispatch Reference
                          </span>
                          <strong className="font-mono text-slate-800">
                            {tr.dispatchReference}
                          </strong>
                        </div>
                      )}
                    </div>
                    {tr.notes && (
                      <p className="text-slate-600 line-clamp-2">
                        <span className="font-semibold text-slate-700">
                          Reason:{" "}
                        </span>
                        {tr.notes}
                      </p>
                    )}
                    {tr.rejectionReason && (
                      <p className="text-rose-700 line-clamp-2">
                        <span className="font-semibold">Rejection Reason: </span>
                        {tr.rejectionReason}
                      </p>
                    )}
                  </CardContent>

                  <CardFooter>
                    <div className="flex flex-wrap items-center gap-2">
                      {tr.status === "REQUESTED" &&
                        actions.includes("approve") && (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={isMutating}
                            onClick={() =>
                              setModalState({ transfer: tr, action: "approve" })
                            }
                          >
                            Approve
                          </Button>
                        )}
                      {tr.status === "REQUESTED" &&
                        actions.includes("reject") && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={isMutating}
                            onClick={() =>
                              setModalState({ transfer: tr, action: "reject" })
                            }
                          >
                            Reject
                          </Button>
                        )}
                      {tr.status === "APPROVED" &&
                        actions.includes("dispatch") && (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={isMutating}
                            onClick={() =>
                              setModalState({ transfer: tr, action: "dispatch" })
                            }
                          >
                            Dispatch Stock
                          </Button>
                        )}
                    </div>
                    <Link
                      href={`/collaboration/transfers/${encodeURIComponent(
                        tr.id
                      )}`}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
                    >
                      <span>Details</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </CardFooter>
                </Card>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>
                Showing {(pagination.page - 1) * pagination.limit + 1}–
                {Math.min(
                  pagination.page * pagination.limit,
                  pagination.total
                )}{" "}
                of {pagination.total} requests
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pagination.page <= 1}
                >
                  <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                  Previous
                </Button>
                <span className="font-semibold">
                  Page {pagination.page} of {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={pagination.page >= totalPages}
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <TransferActionModal
        key={`${modalState.transfer?.id ?? "none"}-${modalState.action ?? "none"}`}
        transfer={modalState.transfer}
        action={modalState.action}
        isSubmitting={isMutating}
        onClose={() => setModalState({ transfer: null, action: null })}
        onConfirm={handleConfirmAction}
      />
    </PharmacyPortalLayout>
  );
}
