// A sales agent per delivery zone. A branch with no agent of its own on its card uses its zone's agent,
// so the driver's "call the agent" button works without filling every branch. Pure functions, no network.
import { localPhone } from './driverLinks.ts';

export type ZoneAgent = { name: string; phone: string };
export type ZoneAgents = Record<string, ZoneAgent>;

/** Only zones with a name or a phone, trimmed, in a fixed order, so two phones compare them simply. */
export function cleanZoneAgents(raw: unknown, zones: string[]): ZoneAgents {
  const out: ZoneAgents = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  for (const z of zones) {
    const a = r[z];
    if (!a || typeof a !== 'object') continue;
    const name = String((a as { name?: unknown }).name ?? '').trim();
    const phone = String((a as { phone?: unknown }).phone ?? '').trim();
    if (name || phone) out[z] = { name, phone };
  }
  return out;
}

export function zoneAgentsKey(za: ZoneAgents, zones: string[]): string {
  return JSON.stringify(cleanZoneAgents(za, zones));
}

/** What the cloud stores: null when no zone has an agent (removes the node). */
export function zoneAgentsObject(za: ZoneAgents, zones: string[]): ZoneAgents | null {
  const c = cleanZoneAgents(za, zones);
  return Object.keys(c).length ? c : null;
}

/** The zones whose phone is filled but doesn't look like an Israeli number. */
export function badZonePhones(za: ZoneAgents): string[] {
  return Object.entries(za)
    .filter(([, a]) => a.phone.trim() && !localPhone(a.phone))
    .map(([z]) => z);
}

/**
 * The agent the driver calls for a branch: the branch's own agent when its card has a phone (an exception),
 * otherwise the agent of the branch's zone.
 */
export function agentForBranch(
  b: { agentName?: string; agentPhone?: string },
  zoneAgent: ZoneAgent | undefined
): { agentName: string; agentPhone: string } {
  if ((b.agentPhone || '').trim()) return { agentName: (b.agentName || '').trim(), agentPhone: (b.agentPhone || '').trim() };
  if (zoneAgent && zoneAgent.phone.trim()) return { agentName: zoneAgent.name.trim(), agentPhone: zoneAgent.phone.trim() };
  return { agentName: (b.agentName || '').trim(), agentPhone: '' };
}
