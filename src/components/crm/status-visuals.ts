import {
  Ban,
  BadgeCheck,
  CircleX,
  Clock,
  Flame,
  Gift,
  Handshake,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  Rocket,
  Sparkles,
  Sprout,
  Truck,
  UserX,
  Wallet,
  WifiOff,
} from "lucide-react";
import { PIPELINE_STATUSES, type PipelineStatus } from "@/lib/crm/pipeline";

type IconType = React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** Lucide icon per lead status. */
export const STATUS_ICON: Record<PipelineStatus, IconType> = {
  follow_up: PhoneCall,
  pending: PhoneCall,
  new: Sparkles,
  hot_prospect: Flame,
  future_prospect: Sprout,
  converted: BadgeCheck,
  sale_rejected: CircleX,
  trial_requested: Gift,
  negotiation: Handshake,
  ready_to_close: Rocket,
  no_response: PhoneMissed,
  number_not_exist: Ban,
  no_incoming_calls: PhoneOff,
  out_of_network: WifiOff,
  temporarily_out_of_service: Clock,
  wrong_lead: UserX,
  delivery_not_available: Truck,
  payment_pending: Wallet,
};

/** Status pill colours (from PIPELINE_STATUSES, so every status list matches). */
export const STATUS_TONE = Object.fromEntries([
  ...PIPELINE_STATUSES.map((s) => [s.value, s.pill]),
  ["pending", PIPELINE_STATUSES.find((s) => s.value === "follow_up")!.pill],
]) as Record<PipelineStatus, string>;
