"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Info, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { PharmacyPortalLayout } from "@/components/layout/PharmacyPortalLayout";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Toast } from "@/components/ui/Toast";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from "@/components/ui/States";
import { DemoNoticeBanner } from "@/components/shared/DemoNoticeBanner";
import { usePharmacyAuth } from "@/context/PharmacyAuthContext";
import {
  buildOperatingHoursEntries,
  canEditPharmacyProfile,
  getPharmacyProfile,
  updatePharmacyProfile,
} from "@/services/pharmacyService";
import type { PharmacyProfileData } from "@/types/pharmacy";
import type { ApiError } from "@/types/api";
import { cn } from "@/lib/cn";

function getVerificationBadgeVariant(
  status?: string
): "success" | "warning" | "error" | "neutral" {
  switch (status) {
    case "VERIFIED":
      return "success";
    case "PENDING":
      return "warning";
    case "REJECTED":
    case "SUSPENDED":
      return "error";
    default:
      return "neutral";
  }
}

export default function PharmacyProfilePage() {
  const { session, logout } = usePharmacyAuth();
  const [profile, setProfile] = useState<PharmacyProfileData | null>(null);
  const [savedProfile, setSavedProfile] = useState<PharmacyProfileData | null>(
    null
  );
  const [source, setSource] = useState<"live" | "preview" | "unavailable">(
    "unavailable"
  );
  const [notice, setNotice] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    variant: "success" | "warning";
    title: string;
    message: string;
  } | null>(null);

  const canEdit = canEditPharmacyProfile(session?.role);

  const loadProfile = useCallback(
    async (signal?: AbortSignal) => {
      if (!session) return;
      try {
        const res = await getPharmacyProfile(session, signal);
        if (signal?.aborted) return;
        setProfile(res.data);
        setSavedProfile(res.data);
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
        setProfile(null);
        setErrorStatus(apiErr.status ?? null);
        if (apiErr.status === 403) {
          setError(
            apiErr.message ||
              "Your account lacks pharmacy membership or permission to view this profile."
          );
        } else if (apiErr.status === 404) {
          setError(
            apiErr.message || "Pharmacy profile was not found."
          );
        } else {
          setError(
            apiErr.message ||
              "Failed to load pharmacy profile. Please retry."
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [session, logout]
  );

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return loadProfile(controller.signal);
      }
      return undefined;
    });
    return () => controller.abort();
  }, [session, loadProfile]);

  const handleRetry = useCallback(() => {
    if (!session || isRefreshing) return;
    setIsRefreshing(true);
    void loadProfile();
  }, [session, isRefreshing, loadProfile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !profile || isSaving || !canEdit) return;

    setIsSaving(true);
    setSaveFeedback(null);

    try {
      const operatingHoursEntries = buildOperatingHoursEntries(
        profile.operatingHours
      );

      await updatePharmacyProfile(session, {
        name: profile.name,
        phone: profile.phone,
        email: profile.email,
        licenseNumber: profile.licenseNumber || null,
        is24x7: profile.operatingHours.is24x7,
        location: {
          address: profile.address,
          area: profile.area,
          city: profile.city,
          state: profile.state,
          pincode: profile.pincode,
        },
        ...(operatingHoursEntries
          ? { operatingHours: operatingHoursEntries }
          : {}),
      });

      // Refresh profile from GET endpoint to display persisted database values
      const refreshed = await getPharmacyProfile(session);
      if (refreshed.data) {
        setProfile(refreshed.data);
        setSavedProfile(refreshed.data);
      }
      setIsEditing(false);
      setSaveFeedback({
        variant: "success",
        title: "Profile Updated",
        message:
          "Pharmacy details, location, and operating hours were saved and refreshed from the database.",
      });
    } catch (err) {
      const apiErr = err as Partial<ApiError>;
      if (apiErr.status === 401) {
        logout();
        return;
      }
      const title =
        apiErr.status === 400
          ? "Validation Error (400)"
          : apiErr.status === 403
            ? "Permission Denied (403)"
            : apiErr.status === 404
              ? "Pharmacy Not Found (404)"
              : "Unable to Save Profile";

      setSaveFeedback({
        variant: "warning",
        title,
        message: apiErr.message || "Failed to update pharmacy profile.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <PharmacyPortalLayout>
      <PageHeader
        breadcrumbs={[
          { label: "Home", href: "/" },
          { label: "Pharmacy Portal", href: "/pharmacy/dashboard" },
          { label: "Pharmacy Profile" },
        ]}
        title="Pharmacy Profile & Licensing"
        description="Manage store contact information, address, operating hours, and inspect verification status."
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
          <div className="flex items-center gap-2">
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
            {profile && canEdit && (
              <Button
                variant={isEditing ? "outline" : "primary"}
                size="sm"
                onClick={() => {
                  if (isEditing && savedProfile) {
                    setProfile(savedProfile);
                  }
                  setIsEditing((prev) => !prev);
                  setSaveFeedback(null);
                }}
              >
                {isEditing ? "Cancel Editing" : "Edit Profile"}
              </Button>
            )}
          </div>
        }
      />

      {notice && (
        <DemoNoticeBanner
          title={source === "preview" ? "Preview Mode" : "Notice"}
          description={notice}
        />
      )}

      {!canEdit && session && (
        <Toast
          variant="info"
          title="Read-Only Access"
          description="Your role has read-only access to store profile details. Only pharmacy owners and managers can edit profile information."
        />
      )}

      {saveFeedback && (
        <Toast
          variant={saveFeedback.variant}
          title={saveFeedback.title}
          description={saveFeedback.message}
        />
      )}

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState
          title={
            errorStatus === 403
              ? "Pharmacy Access Denied (403)"
              : errorStatus === 404
                ? "Pharmacy Profile Not Found (404)"
                : "Unable to load profile"
          }
          description={error}
          actionLabel={errorStatus === 403 ? undefined : "Retry"}
          onAction={errorStatus === 403 ? undefined : handleRetry}
        />
      ) : !profile ? (
        <EmptyState
          title="No pharmacy profile found"
          description="No profile record was returned for this pharmacy."
        />
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* License & Verification Status (Read-only — controlled by platform administration) */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  Regulatory & Verification Status
                </CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={getVerificationBadgeVariant(
                      profile.verificationStatus
                    )}
                    dot
                  >
                    {profile.verificationStatus}
                  </Badge>
                  {typeof profile.isLicensedVerified === "boolean" && (
                    <Badge
                      variant={profile.isLicensedVerified ? "info" : "neutral"}
                    >
                      {profile.isLicensedVerified
                        ? "Licence Verified"
                        : "Licence Pending Verification"}
                    </Badge>
                  )}
                </div>
              </div>
              <CardDescription>
                Verification and licence approval decisions are controlled
                exclusively by the platform administration team.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                  {profile.verificationStatus === "VERIFIED" ? (
                    <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                  )}
                  <div>
                    <span className="text-slate-500 block">
                      Drug License Number
                    </span>
                    <strong className="font-mono text-slate-900 text-sm">
                      {profile.licenseNumber || "Not provided"}
                    </strong>
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-slate-500 block">Registered Email</span>
                  <strong className="text-slate-900 text-sm">
                    {profile.email ?? "Not set"}
                  </strong>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 text-sky-900 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                <span>
                  {profile.verificationStatus === "VERIFIED"
                    ? "Your pharmacy is verified by the MediFind Connect platform administration team."
                    : profile.verificationStatus === "REJECTED"
                      ? "Your pharmacy verification was rejected. Update any required store details and contact platform administration for re-review."
                      : profile.verificationStatus === "SUSPENDED"
                        ? "Your pharmacy account is currently suspended. Contact platform administration for assistance."
                        : "Your pharmacy verification is currently pending review by the platform administration team."}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Store Contact & Address */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Store Identity & Location
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Pharmacy Name"
                value={profile.name}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, name: e.target.value })
                }
              />
              <Input
                label="Contact Phone"
                value={profile.phone}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, phone: e.target.value })
                }
              />
              <Input
                label="Registered Email"
                type="email"
                value={profile.email ?? ""}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    email: e.target.value || null,
                  })
                }
              />
              <Input
                label="Drug License Number"
                value={profile.licenseNumber}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, licenseNumber: e.target.value })
                }
              />
              <Input
                label="Address"
                value={profile.address}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, address: e.target.value })
                }
              />
              <Input
                label="Area / Locality"
                value={profile.area}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, area: e.target.value })
                }
              />
              <Input
                label="City"
                value={profile.city}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, city: e.target.value })
                }
              />
              <Input
                label="State"
                value={profile.state}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, state: e.target.value })
                }
              />
              <Input
                label="PIN Code"
                value={profile.pincode}
                disabled={!isEditing || !canEdit}
                onChange={(e) =>
                  setProfile({ ...profile, pincode: e.target.value })
                }
              />
            </CardContent>
          </Card>

          {/* Operating Hours */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Operating Hours</CardTitle>
              <CardDescription>
                Use 24-hour HH:MM - HH:MM format (e.g. 08:00 - 22:00) or Closed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isEditing || !canEdit}
                  checked={profile.operatingHours.is24x7}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      operatingHours: {
                        ...profile.operatingHours,
                        is24x7: e.target.checked,
                      },
                    })
                  }
                />
                <span>Open 24 Hours (24x7)</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Input
                  label="Monday – Friday"
                  placeholder="08:00 - 22:00"
                  value={profile.operatingHours.weekdays}
                  disabled={!isEditing || !canEdit || profile.operatingHours.is24x7}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      operatingHours: {
                        ...profile.operatingHours,
                        weekdays: e.target.value,
                      },
                    })
                  }
                />
                <Input
                  label="Saturday"
                  placeholder="09:00 - 21:00"
                  value={profile.operatingHours.saturday}
                  disabled={!isEditing || !canEdit || profile.operatingHours.is24x7}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      operatingHours: {
                        ...profile.operatingHours,
                        saturday: e.target.value,
                      },
                    })
                  }
                />
                <Input
                  label="Sunday"
                  placeholder="Closed"
                  value={profile.operatingHours.sunday}
                  disabled={!isEditing || !canEdit || profile.operatingHours.is24x7}
                  onChange={(e) =>
                    setProfile({
                      ...profile,
                      operatingHours: {
                        ...profile.operatingHours,
                        sunday: e.target.value,
                      },
                    })
                  }
                />
              </div>

              {isEditing && canEdit && (
                <div className="pt-2 flex justify-end">
                  <Button type="submit" isLoading={isSaving}>
                    Save Changes
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </form>
      )}
    </PharmacyPortalLayout>
  );
}
