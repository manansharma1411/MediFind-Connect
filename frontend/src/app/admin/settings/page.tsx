"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock, Save, ShieldCheck } from "lucide-react";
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
import { Select } from "@/components/ui/Select";
import { Toast } from "@/components/ui/Toast";
import { ErrorState, LoadingSkeleton } from "@/components/ui/States";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import {
  getAdminPlatformSettings,
  updateAdminPlatformSettings,
} from "@/services/adminVerificationService";
import {
  formatUtcTimestamp,
  getAdminDataStatusBadge,
} from "@/lib/adminVerificationUtils";
import type {
  AdminPlatformSettings,
  PlatformStatusValue,
  ShortageAlertThresholdLevel,
} from "@/types/adminVerification";
import type { ApiError } from "@/types/api";

export default function AdminSettingsPage() {
  const { session, logout } = usePharmacyAuth();
  const [settings, setSettings] = useState<AdminPlatformSettings | null>(null);
  const [reason, setReason] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    variant: "success" | "warning" | "info";
    title: string;
    description: string;
  } | null>(null);

  const loadSettings = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await getAdminPlatformSettings(session, signal);
        if (signal?.aborted) return;
        setSettings(res);
        setError(null);
      } catch (err) {
        const apiErr = err as Partial<ApiError>;
        if (apiErr.code === "REQUEST_CANCELLED") return;
        if (apiErr.status === 401) {
          logout();
          return;
        }
        setError(
          apiErr.message || "Unable to load platform settings from backend."
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [session, logout]
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadSettings(controller.signal));
    return () => controller.abort();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || isSaving) return;

    const timeout = settings.sessionAndAccess.adminSessionTimeoutMinutes;
    if (Number.isNaN(timeout) || timeout < 15 || timeout > 480) {
      setToast({
        variant: "warning",
        title: "Validation Error",
        description:
          "Admin session timeout must be between 15 and 480 minutes.",
      });
      return;
    }

    setIsSaving(true);
    setToast(null);
    try {
      await updateAdminPlatformSettings(session, {
        pharmacyVerification: settings.pharmacyVerification,
        platformOperations: {
          maintenanceMode: settings.platformOperations.maintenanceMode,
          maintenanceMessage:
            settings.platformOperations.maintenanceMessage?.trim() || null,
          platformStatus: settings.platformOperations.platformStatus,
        },
        notifications: settings.notifications,
        sessionAndAccess: {
          adminSessionTimeoutMinutes: timeout,
        },
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      setReason("");
      await loadSettings();
      setToast({
        variant: "success",
        title: "Settings Saved",
        description:
          "Platform settings have been persisted and refreshed from the backend.",
      });
    } catch (err) {
      const apiErr = err as Partial<ApiError>;
      if (apiErr.status === 401) {
        logout();
        return;
      }
      setToast({
        variant: "warning",
        title: "Save Failed",
        description: apiErr.message || "Unable to save platform settings.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const statusBadge = getAdminDataStatusBadge({
    isLoading,
    error,
    source: error ? "unavailable" : "live",
    itemCount: settings ? 1 : 0,
  });

  return (
    <SuperAdminLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Super Admin", href: "/admin" },
          { label: "Settings" },
        ]}
        title="Platform Admin Settings"
        description="Configure verification policies, operational status, alerts, and review mandatory security controls."
        badge={
          <Badge variant={statusBadge.variant} dot>
            {statusBadge.label}
          </Badge>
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

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : error || !settings ? (
        <ErrorState
          title="API Unavailable"
          description={
            error || "Unable to load persisted settings from backend."
          }
          actionLabel="Retry"
          onAction={() => {
            setIsLoading(true);
            void loadSettings();
          }}
        />
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* 1. Pharmacy Verification Policy */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Pharmacy Verification Policy
              </CardTitle>
              <CardDescription>
                Controls onboarding review requirements and pending-store
                collaboration access.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <div>
                  <p className="font-semibold text-slate-900">
                    Require Manual License Verification
                  </p>
                  <p className="text-xs text-slate-500">
                    Newly registered pharmacies remain PENDING until reviewed by
                    an administrator.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={
                    settings.pharmacyVerification.requireManualVerification
                  }
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      pharmacyVerification: {
                        ...settings.pharmacyVerification,
                        requireManualVerification: e.target.checked,
                      },
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <div>
                  <p className="font-semibold text-slate-900">
                    Allow Pending Pharmacy Collaboration
                  </p>
                  <p className="text-xs text-slate-500">
                    Permit unverified pharmacies to participate in
                    inter-pharmacy transfer requests.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={
                    settings.pharmacyVerification
                      .allowPendingPharmacyCollaboration
                  }
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      pharmacyVerification: {
                        ...settings.pharmacyVerification,
                        allowPendingPharmacyCollaboration: e.target.checked,
                      },
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
              </label>
            </CardContent>
          </Card>

          {/* 2. Platform Operations */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Platform Operations</CardTitle>
              <CardDescription>
                Operational status and optional maintenance banner message.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Platform Status"
                value={settings.platformOperations.platformStatus}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    platformOperations: {
                      ...settings.platformOperations,
                      platformStatus: e.target.value as PlatformStatusValue,
                    },
                  })
                }
                options={[
                  { value: "OPERATIONAL", label: "Operational" },
                  { value: "DEGRADED", label: "Degraded" },
                  { value: "MAINTENANCE", label: "Maintenance" },
                ]}
              />
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.platformOperations.maintenanceMode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        platformOperations: {
                          ...settings.platformOperations,
                          maintenanceMode: e.target.checked,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>Enable Maintenance Mode</span>
                </label>
              </div>
              <div className="sm:col-span-2">
                <Input
                  label="Maintenance Message (Optional)"
                  value={settings.platformOperations.maintenanceMessage ?? ""}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      platformOperations: {
                        ...settings.platformOperations,
                        maintenanceMessage: e.target.value,
                      },
                    })
                  }
                  placeholder="Scheduled maintenance window notice..."
                />
              </div>
            </CardContent>
          </Card>

          {/* 3. Notifications & Alerts */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Notifications & Shortage Alerts
              </CardTitle>
              <CardDescription>
                Control admin notification triggers and shortage threshold
                sensitivity.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="space-y-2.5 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.notifications.adminAlertsEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        notifications: {
                          ...settings.notifications,
                          adminAlertsEnabled: e.target.checked,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>Enable Admin Alerts</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      settings.notifications.newPharmacyRegistrationAlert
                    }
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        notifications: {
                          ...settings.notifications,
                          newPharmacyRegistrationAlert: e.target.checked,
                        },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>Alert on New Pharmacy Registration</span>
                </label>
              </div>
              <Select
                label="Shortage Alert Threshold Level"
                value={settings.notifications.shortageAlertThresholdLevel}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notifications: {
                      ...settings.notifications,
                      shortageAlertThresholdLevel: e.target
                        .value as ShortageAlertThresholdLevel,
                    },
                  })
                }
                options={[
                  { value: "HIGH_ONLY", label: "High Risk Only" },
                  { value: "MEDIUM_AND_HIGH", label: "Medium & High Risk" },
                  { value: "ALL", label: "All Risk Levels" },
                ]}
              />
            </CardContent>
          </Card>

          {/* 4. Session & Mandatory Security Controls */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600" />
                Session & Mandatory Security Controls
              </CardTitle>
              <CardDescription>
                Last updated: {formatUtcTimestamp(settings.updatedAt)}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-xs">
                <Input
                  label="Admin Session Timeout (Minutes: 15–480)"
                  type="number"
                  min={15}
                  max={480}
                  value={String(
                    settings.sessionAndAccess.adminSessionTimeoutMinutes
                  )}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      sessionAndAccess: {
                        ...settings.sessionAndAccess,
                        adminSessionTimeoutMinutes: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      Strict Administrator RBAC
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      Mandatory server-enforced policy (read-only)
                    </p>
                  </div>
                  <Badge variant="brand">
                    <Lock className="w-3 h-3 mr-1" />
                    {settings.sessionAndAccess.enforceStrictAdminRbac
                      ? "Enforced"
                      : "Disabled"}
                  </Badge>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      Audit Reason on Sensitive Actions
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      Mandatory governance audit policy (read-only)
                    </p>
                  </div>
                  <Badge variant="brand">
                    <Lock className="w-3 h-3 mr-1" />
                    {settings.sessionAndAccess
                      .requireAuditReasonOnSensitiveActions
                      ? "Enforced"
                      : "Disabled"}
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end justify-between">
              <div className="flex-1">
                <Input
                  label="Change Reason (Recorded in Audit Logs)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Updated shortage threshold for winter monitoring"
                />
              </div>
              <Button
                type="submit"
                isLoading={isSaving}
                leftIcon={<Save className="w-4 h-4" />}
              >
                Save Settings
              </Button>
            </CardContent>
          </Card>
        </form>
      )}
    </SuperAdminLayout>
  );
}
