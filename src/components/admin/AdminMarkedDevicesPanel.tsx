/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React from 'react';
import { RotateCcw } from 'lucide-react';
import type { ClientClaimedFreeTrialDevice } from '../../services/trialPinClientService';

export interface AdminMarkedDevicesPanelProps {
  loading: boolean;
  adminAuditLoading: boolean;
  adminClaimedDevices: ClientClaimedFreeTrialDevice[];
  filteredClaimedDevices: ClientClaimedFreeTrialDevice[];
  confirmResetDeviceHash: string | null;
  onSetConfirmResetDeviceHash: (hash: string | null) => void;
  onResetClaimedDevice: (deviceIdHash: string, maskedDeviceId: string) => void;
}

export const AdminMarkedDevicesPanel: React.FC<AdminMarkedDevicesPanelProps> = ({
  loading,
  adminAuditLoading,
  adminClaimedDevices,
  filteredClaimedDevices,
  confirmResetDeviceHash,
  onSetConfirmResetDeviceHash,
  onResetClaimedDevice,
}) => {
  return (
    <div className="space-y-3" data-testid="marked-devices-panel">
      <div className="rounded-md border border-[#FFB020]/40 bg-[#181207] px-3 py-2.5 font-mono text-[11px] text-[#FFE0A3]">
        Devices listed below have already claimed their one-time 30-minute free trial and cannot
        generate another free trial. They may still enter any Staff-issued 8-digit PIN, or you may
        reset a device mark below if an exception is needed.
      </div>

      <div className="overflow-x-auto rounded-md border border-[#203653] bg-[#0E192A]">
        <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-[#203653] bg-[#060B14] text-[10px] uppercase text-[#91A4BD]">
              <th className="px-3 py-2">Masked Device ID</th>
              <th className="px-3 py-2">Workstation &amp; Technician</th>
              <th className="px-3 py-2">Trial ID</th>
              <th className="px-3 py-2">Claimed At</th>
              <th className="px-3 py-2 text-right">Governance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#203653]/70">
            {adminAuditLoading && adminClaimedDevices.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-5 text-center text-[#91A4BD]">
                  Loading marked free-trial devices...
                </td>
              </tr>
            ) : filteredClaimedDevices.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-5 text-center text-[#91A4BD]">
                  {adminClaimedDevices.length === 0
                    ? 'No devices have claimed a self-service 30-minute free trial yet.'
                    : 'No marked devices match the active search filter.'}
                </td>
              </tr>
            ) : (
              filteredClaimedDevices.map((dev) => {
                const confirming = confirmResetDeviceHash === dev.deviceIdHash;
                return (
                  <tr
                    key={dev.deviceIdHash}
                    className="hover:bg-[#132238]/60 align-middle"
                  >
                    <td className="px-3 py-2 font-bold text-[#EAF3FF] whitespace-nowrap">
                      {dev.maskedDeviceId}
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-[#EAF3FF] font-semibold">
                        {dev.technicianName || 'Technician'}
                      </div>
                      <div className="text-[9.5px] text-[#91A4BD]">{dev.deviceLabel}</div>
                    </td>
                    <td className="px-3 py-2 text-[#19C8F5] whitespace-nowrap">
                      {dev.trialId}
                    </td>
                    <td className="px-3 py-2 text-[#91A4BD] whitespace-nowrap">
                      {new Date(dev.claimedAtMs).toLocaleString()}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-1.5">
                        {confirming ? (
                          <>
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() =>
                                onResetClaimedDevice(dev.deviceIdHash, dev.maskedDeviceId)
                              }
                              className="rounded border border-[#FF4D62]/70 bg-[#FF4D62]/20 px-2 py-1 text-[10px] font-bold text-[#FFD1D8] hover:bg-[#FF4D62]/30 cursor-pointer whitespace-nowrap"
                            >
                              Confirm Reset
                            </button>
                            <button
                              type="button"
                              onClick={() => onSetConfirmResetDeviceHash(null)}
                              className="rounded border border-[#203653] bg-[#060B14] px-2 py-1 text-[10px] text-[#91A4BD] hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => onSetConfirmResetDeviceHash(dev.deviceIdHash)}
                            className="inline-flex items-center gap-1 rounded border border-[#FFB020]/60 bg-[#FFB020]/15 px-2 py-1 text-[10px] font-bold text-[#FFB020] hover:bg-[#FFB020]/25 cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset Trial Mark</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
