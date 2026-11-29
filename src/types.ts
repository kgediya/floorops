export interface VenueItem { id: string; name: string }
export interface Activity extends VenueItem {
  roomId: string;
  equipmentId: string;
  start: string;
  duration: number;
}
export interface Task { role: string; instruction: string; done: boolean; by?: string }
export interface Change {
  id: string;
  revision: number;
  round: number;
  title: string;
  action: string;
  scope: string;
  status: 'pending' | 'working' | 'blocked' | 'ready' | 'publishing' | 'published' | 'dismissed';
  tasks: Task[];
  updates: Partial<Activity>[];
  announcement: string;
  proposal: { kind: 'equipment' | 'room' | 'delay' };
  fallback?: { spareId: string; action: string } | null;
  crewReceipt?: { error?: string };
  receipt?: { transport: 'demo' | 'telegram'; messageId: string | number; link?: string };
}
export interface State {
  mode: 'demo' | 'telegram';
  event: { name: string; rooms: VenueItem[]; equipment: VenueItem[]; activities: Activity[] };
  changes: Change[];
  timeline: { text: string; at: string }[];
}

export const roleNames: Record<string, string> = { av: 'AV', floor: 'Floor crew', checkin: 'Check-in', program: 'Program' };
export const statusNames: Record<Change['status'], string> = {
  pending: 'Needs approval',
  working: 'Crew preparing',
  blocked: 'Fallback needed',
  ready: 'Ready to publish',
  publishing: 'Delivery pending',
  published: 'Published',
  dismissed: 'Dismissed',
};
