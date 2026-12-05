/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';
import { Ban, Copy, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import {
  formatStaffRoleLabel,
  type AssignedStaffRole,
  type ClientStaffIssuerRecord,
} from '../../services/trialPinClientService';

export interface NewlyIssuedStaffPinBanner {
  displayName: string;
  role: AssignedStaffRole;
  formattedPin: string;
}

export interface AdminStaffRolesPanelProps {
  loading: boolean;
  adminAuditLoading: boolean;
  staffNameInput: string;
  onStaffNameChange: (val: string) => void;
  staffRoleInput: AssignedStaffRole;
  onStaffRoleChange: (val: AssignedStaffRole) => void;
  staffEmailInput: string;
  onStaffEmailChange: (val: string) => void;
  staffCustomPinInput: string;
  onStaffCustomPinChange: (val: string) => void;
  newlyIssuedStaffPin: NewlyIssuedStaffPinBanner | null;
  staffRoleFilter: 'ALL' | 'PROFESSOR' | 'ADMIN' | 'REVOKED';
  onStaffRoleFilterChange: (val: 'ALL' | 'PROFESSOR' | 'ADMIN' | 'REVOKED') => void;
  adminStaffIssuers: ClientStaffIssuerRecord[];
  filteredStaffIssuers: ClientStaffIssuerRecord[];
  onSubmitCreateStaff: (e: React.FormEvent) => void;
  onCopyText: (text: string, label: string) => void;
  onRotateStaffPin: (staff: ClientStaffIssuerRecord) => void;
  onToggleStaffRevocation: (staff: ClientStaffIssuerRecord) => void;
}

export const AdminStaffRolesPanel: React.FC<AdminStaffRolesPanelProps> = ({
  loading,
  adminAuditLoading,
  staffNameInput,
  onStaffNameChange,
  staffRoleInput,
  onStaffRoleChange,
  staffEmailInput,
  onStaffEmailChange,
  staffCustomPinInput,
  onStaffCustomPinChange,
  newlyIssuedStaffPin,
  staffRoleFilter,
  onStaffRoleFilterChange,
  adminStaffIssuers,
  filteredStaffIssuers,
  onSubmitCreateStaff,
  onCopyText,
  onRotateStaffPin,
  onToggleStaffRevocation,
}) => {
  return (
    <div className="space-y-3" data-testid="staff-roles-panel">
      {/* Assign Admin / Professor Form */}
      <form
        onSubmit={onSubmitCreateStaff}
        className="rounded-md border border-[#203653] bg-[#060B14] p-3 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-hud text-xs font-bold uppercase tracking-wider text-[#20D889]">
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Assign Admin or Professor Issuer Account</span>
          </div>
          <span className="font-mono text-[10px] text-[#91A4BD]">
            Can issue 4h–1y switchable passes · Cannot manage staff or reset device marks
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div className="sm:col-span-3">
            <label className="mb-1 block font-mono text-[10px] uppercase text-[#91A4BD]">
              Display Name
            </label>
            <input
              type="text"
              value={staffNameInput}
              onChange={(e) => onStaffNameChange(e.target.value)}
              placeholder="e.g. Prof. Santos"
              maxLength={80}
              required
              className="w-full min-h-[36px] rounded border border-[#203653] bg-[#0A1220] px-2.5 font-mono text-xs text-[#EAF3FF] focus:border-[#20D889] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block font-mono text-[10px] uppercase text-[#91A4BD]">
              Role
            </label>
            <select
              value={staffRoleInput}
              onChange={(e) => onStaffRoleChange(e.target.value as AssignedStaffRole)}
              className="w-full min-h-[36px] rounded border border-[#203653] bg-[#0A1220] px-2 font-mono text-xs text-[#EAF3FF]"
            >
              <option value="PROFESSOR">Professor</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block font-mono text-[10px] uppercase text-[#91A4BD]">
              Google Email (Optional)
            </label>
            <input
              type="email"
              value={staffEmailInput}
              onChange={(e) => onStaffEmailChange(e.target.value)}
              placeholder="prof@academy.edu"
              className="w-full min-h-[36px] rounded border border-[#203653] bg-[#0A1220] px-2.5 font-mono text-xs text-[#EAF3FF] focus:border-[#20D889] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block font-mono text-[10px] uppercase text-[#91A4BD]">
              Custom PIN (Opt)
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={staffCustomPinInput}
              onChange={(e) =>
                onStaffCustomPinChange(e.target.value.replace(/\D/g, '').slice(0, 12))
              }
              placeholder="Auto 8-digit"
              className="w-full min-h-[36px] rounded border border-[#203653] bg-[#0A1220] px-2.5 font-mono text-xs text-[#EAF3FF] focus:border-[#20D889] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={loading || staffNameInput.trim().length < 2}
              className="min-h-[36px] w-full rounded border border-[#20D889]/70 bg-[#20D889]/18 px-3 font-hud text-[11px] font-bold uppercase tracking-wider text-[#20D889] hover:bg-[#20D889]/28 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Assign Role
            </button>
          </div>
        </div>

        {newlyIssuedStaffPin && (
          <div
            data-testid="newly-issued-staff-pin-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#20D889]/65 bg-[#0A261B] p-3"
          >
            <div>
              <div className="font-mono text-[10px] font-bold uppercase text-[#20D889]">
                One-Time Staff PIN · {newlyIssuedStaffPin.displayName} (
                {formatStaffRoleLabel(newlyIssuedStaffPin.role)})
              </div>
              <div className="mt-0.5 font-mono text-xl font-bold tracking-[0.2em] text-white tabular-nums">
                {newlyIssuedStaffPin.formattedPin}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCopyText(newlyIssuedStaffPin.formattedPin, 'Staff PIN')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[#20D889]/70 bg-[#060B14] px-3 py-1 font-mono text-xs font-bold text-[#20D889] hover:bg-[#20D889]/15 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy Staff PIN</span>
            </button>
          </div>
        )}
      </form>

      {/* Role Filter Row */}
      <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
        {(['ALL', 'PROFESSOR', 'ADMIN', 'REVOKED'] as const).map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onStaffRoleFilterChange(opt)}
            className={`rounded border px-2 py-0.5 font-bold uppercase cursor-pointer whitespace-nowrap ${
              staffRoleFilter === opt
                ? 'border-[#20D889] bg-[#20D889]/15 text-[#20D889]'
                : 'border-[#203653] bg-[#060B14] text-[#91A4BD] hover:text-[#EAF3FF]'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>

      {/* Staff Issuers Table */}
      <div className="overflow-x-auto rounded-md border border-[#203653] bg-[#0E192A]">
        <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-[#203653] bg-[#060B14] text-[10px] uppercase text-[#91A4BD]">
              <th className="px-3 py-2">Staff Member</th>
              <th className="px-3 py-2">Role</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Issued</th>
              <th className="px-3 py-2">Last Login</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#203653]/70">
            {adminAuditLoading && adminStaffIssuers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-5 text-center text-[#91A4BD]">
                  Loading assigned Admin &amp; Professor accounts...
                </td>
              </tr>
            ) : filteredStaffIssuers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-5 text-center text-[#91A4BD]">
                  {adminStaffIssuers.length === 0
                    ? 'No Admin or Professor accounts assigned yet. Use the form above to assign one.'
                    : 'No staff accounts match the active role or search filter.'}
                </td>
              </tr>
            ) : (
              filteredStaffIssuers.map((staff) => (
                <tr key={staff.staffId} className="hover:bg-[#132238]/60 align-middle">
                  <td className="px-3 py-2">
                    <div className="font-bold text-[#EAF3FF]">{staff.displayName}</div>
                    <div className="text-[9.5px] text-[#91A4BD]">
                      {staff.email || 'PIN login only'}
                    </div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                        staff.role === 'PROFESSOR'
                          ? 'border-[#20D889]/50 bg-[#20D889]/12 text-[#20D889]'
                          : 'border-[#19C8F5]/50 bg-[#19C8F5]/12 text-[#19C8F5]'
                      }`}
                    >
                      {formatStaffRoleLabel(staff.role)}
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                        staff.status === 'ACTIVE'
                          ? 'border-[#20D889]/50 bg-[#20D889]/12 text-[#20D889]'
                          : 'border-[#FF4D62]/60 bg-[#FF4D62]/15 text-[#FF4D62]'
                      }`}
                    >
                      {staff.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[#EAF3FF]">
                    {staff.issuedCount}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-[#91A4BD]">
                    {staff.lastLoginAtMs
                      ? new Date(staff.lastLoginAtMs).toLocaleString()
                      : 'Never'}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onRotateStaffPin(staff)}
                        className="inline-flex items-center gap-1 rounded border border-[#19C8F5]/50 bg-[#19C8F5]/12 px-2 py-1 text-[10px] font-bold text-[#19C8F5] hover:bg-[#19C8F5]/22 cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound className="h-3 w-3" />
                        <span>Rotate PIN</span>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onToggleStaffRevocation(staff)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                          staff.status === 'REVOKED'
                            ? 'border-[#FFB020]/60 bg-[#FFB020]/15 text-[#FFB020] hover:bg-[#FFB020]/25'
                            : 'border-[#FF4D62]/65 bg-[#FF4D62]/15 text-[#FF4D62] hover:bg-[#FF4D62]/25'
                        }`}
                      >
                        {staff.status === 'REVOKED' ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : (
                          <Ban className="h-3 w-3" />
                        )}
                        <span>{staff.status === 'REVOKED' ? 'Restore' : 'Revoke'}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
