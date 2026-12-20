import { z } from "zod";
import { pincodeSchema } from "./schemas";

export const LOGISTICS_DISPATCH_QUEUE_NAME = "logistics-dispatch" as const;

export const logisticsDispatchJobSchema = z
  .object({
    orderId: z.string().uuid().optional(),
    referenceId: z.string().min(1).max(32).optional(),
    razorpayPaymentId: z.string().min(1).optional(),
  })
  .refine(
    (data) => Boolean(data.orderId || data.referenceId || data.razorpayPaymentId),
    {
      message:
        "At least one of orderId, referenceId, or razorpayPaymentId is required",
    },
  );

export type LogisticsDispatchJobData = z.infer<typeof logisticsDispatchJobSchema>;

export const shiprocketServiceabilityInputSchema = z.object({
  pickupPincode: pincodeSchema,
  deliveryPincode: pincodeSchema,
  weightKg: z.number().positive().max(50).default(0.5),
  cod: z.boolean().default(false),
});

export type ShiprocketServiceabilityInput = z.infer<
  typeof shiprocketServiceabilityInputSchema
>;

export const shiprocketServiceabilityResultSchema = z.object({
  serviceable: z.boolean(),
  courierCompanyId: z.number().int().positive().optional(),
  courierName: z.string().min(1).optional(),
  freightChargePaise: z.number().int().nonnegative().optional(),
  estimatedDeliveryDays: z.number().int().positive().optional(),
  reason: z.string().optional(),
});

export type ShiprocketServiceabilityResult = z.infer<
  typeof shiprocketServiceabilityResultSchema
>;

const shiprocketScanSchema = z
  .object({
    date: z.string().optional(),
    status: z.string().optional(),
    activity: z.string().optional(),
    location: z.string().optional(),
  })
  .passthrough();

export const shiprocketWebhookPayloadSchema = z
  .object({
    awb: z.string().min(1),
    courier_name: z.string().optional(),
    current_status: z.string().min(1),
    current_status_id: z.union([z.number(), z.string()]).optional(),
    shipment_status: z.string().optional(),
    shipment_status_id: z.union([z.number(), z.string()]).optional(),
    current_timestamp: z.string().optional(),
    order_id: z.union([z.string(), z.number()]).optional(),
    sr_order_id: z.union([z.string(), z.number()]).optional(),
    etd: z.string().optional(),
    scans: z.array(shiprocketScanSchema).optional(),
  })
  .passthrough();

export type ShiprocketWebhookPayload = z.infer<
  typeof shiprocketWebhookPayloadSchema
>;

export interface ShiprocketTrackingEvent {
  eventId: string;
  awbCode: string;
  referenceId?: string;
  courierName?: string;
  currentStatus: string;
  statusId?: string;
  timestamp?: string;
  etd?: string;
}

export function normalizeShiprocketWebhook(
  payload: ShiprocketWebhookPayload,
): ShiprocketTrackingEvent {
  const statusId =
    payload.current_status_id !== undefined
      ? String(payload.current_status_id)
      : payload.shipment_status_id !== undefined
        ? String(payload.shipment_status_id)
        : undefined;

  const timestamp = payload.current_timestamp?.trim() || undefined;
  const normalizedStatus = payload.current_status.trim().toUpperCase();
  const eventId = `sr:${payload.awb.trim()}:${statusId ?? normalizedStatus}:${timestamp ?? "latest"}`;

  return {
    eventId,
    awbCode: payload.awb.trim(),
    referenceId:
      payload.order_id !== undefined ? String(payload.order_id).trim() : undefined,
    courierName: payload.courier_name?.trim() || undefined,
    currentStatus: normalizedStatus,
    statusId,
    timestamp,
    etd: payload.etd?.trim() || undefined,
  };
}