import {
  type BuyerAddress,
  type ShiprocketServiceabilityInput,
  shiprocketServiceabilityInputSchema,
  type ShiprocketServiceabilityResult,
} from "@boli/shared";
import { z } from "zod";

const DEFAULT_BASE_URL = "https://apiv2.shiprocket.in/v1/external";
// Shiprocket JWT tokens are valid for 10 days; refresh after 9 days.
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000;

const loginResponseSchema = z.object({
  token: z.string().min(1),
});

const courierCompanySchema = z
  .object({
    courier_company_id: z.number().int().positive(),
    courier_name: z.string().min(1),
    rate: z.union([z.number(), z.string()]).optional(),
    freight_charge: z.union([z.number(), z.string()]).optional(),
    estimated_delivery_days: z.union([z.number(), z.string()]).optional(),
    rating: z.union([z.number(), z.string()]).optional(),
  })
  .passthrough();

const serviceabilityResponseSchema = z
  .object({
    status: z.number().optional(),
    data: z
      .object({
        available_courier_companies: z.array(courierCompanySchema).optional(),
      })
      .optional(),
  })
  .passthrough();

const createOrderResponseSchema = z
  .object({
    order_id: z.number().int().positive(),
    shipment_id: z.number().int().positive(),
  })
  .passthrough();

const assignAwbResponseSchema = z
  .object({
    awb_assign_status: z.number().optional(),
    response: z
      .object({
        data: z
          .object({
            awb_code: z.string().min(1),
            courier_name: z.string().optional(),
          })
          .passthrough(),
      })
      .optional(),
  })
  .passthrough();

export interface CreateShiprocketShipmentInput {
  referenceId: string;
  orderDateIso: string;
  pickupLocation: string;
  buyerName: string;
  buyerPhone: string;
  buyerAddress: BuyerAddress;
  itemCode: string;
  itemTitle: string;
  amountPaise: number;
  courierCompanyId?: number;
  weightKg?: number;
}

export interface CreateShiprocketShipmentResult {
  shiprocketOrderId: number;
  shipmentId: number;
  awbCode: string;
  courierName: string;
}

export interface ShiprocketService {
  checkServiceability(
    input: ShiprocketServiceabilityInput,
  ): Promise<ShiprocketServiceabilityResult>;
  createOrderAndAssignAwb(
    input: CreateShiprocketShipmentInput,
  ): Promise<CreateShiprocketShipmentResult>;
}

export interface ShiprocketClientOptions {
  email: string;
  password: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export class ShiprocketApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "ShiprocketApiError";
  }
}

function toNumber(value: number | string | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function normalizePhone10(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits.padEnd(10, "0");
}

function formatShiprocketDate(iso: string): string {
  const date = new Date(iso);
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export class ShiprocketClient implements ShiprocketService {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private cachedToken: string | null = null;
  private tokenExpiresAtMs = 0;

  constructor(private readonly options: ShiprocketClientOptions) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => Date.now());
  }

  async getAuthToken(forceRefresh = false): Promise<string> {
    const currentMs = this.now();
    if (
      !forceRefresh &&
      this.cachedToken &&
      currentMs < this.tokenExpiresAtMs
    ) {
      return this.cachedToken;
    }

    const res = await this.fetchImpl(`${this.baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: this.options.email,
        password: this.options.password,
      }),
    });

    if (!res.ok) {
      throw new ShiprocketApiError(
        `Shiprocket auth failed with status ${res.status}`,
        res.status,
      );
    }

    const parsed = loginResponseSchema.parse(await res.json());
    this.cachedToken = parsed.token;
    this.tokenExpiresAtMs = currentMs + TOKEN_TTL_MS;
    return parsed.token;
  }

  private async authedFetch(
    path: string,
    init: RequestInit,
    retried = false,
  ): Promise<Response> {
    const token = await this.getAuthToken(retried);
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });

    if (res.status === 401 && !retried) {
      this.cachedToken = null;
      this.tokenExpiresAtMs = 0;
      return this.authedFetch(path, init, true);
    }

    return res;
  }

  async checkServiceability(
    rawInput: ShiprocketServiceabilityInput,
  ): Promise<ShiprocketServiceabilityResult> {
    const input = shiprocketServiceabilityInputSchema.parse(rawInput);
    const params = new URLSearchParams({
      pickup_postcode: input.pickupPincode,
      delivery_postcode: input.deliveryPincode,
      weight: String(input.weightKg),
      cod: input.cod ? "1" : "0",
    });

    const res = await this.authedFetch(
      `/courier/serviceability/?${params.toString()}`,
      { method: "GET" },
    );

    if (!res.ok) {
      throw new ShiprocketApiError(
        `Shiprocket serviceability failed with status ${res.status}`,
        res.status,
      );
    }

    const parsed = serviceabilityResponseSchema.parse(await res.json());
    const couriers = parsed.data?.available_courier_companies ?? [];
    if (couriers.length === 0) {
      return {
        serviceable: false,
        reason: "No serviceable courier found for this pincode pair",
      };
    }

    const sorted = [...couriers].sort((a, b) => {
      const rateA = toNumber(a.rate ?? a.freight_charge);
      const rateB = toNumber(b.rate ?? b.freight_charge);
      return rateA - rateB;
    });

    const best = sorted[0];
    if (!best) {
      return {
        serviceable: false,
        reason: "No serviceable courier available",
      };
    }

    const freightRupees = toNumber(best.rate ?? best.freight_charge);
    const eta = Math.max(1, Math.round(toNumber(best.estimated_delivery_days) || 4));

    return {
      serviceable: true,
      courierCompanyId: best.courier_company_id,
      courierName: best.courier_name,
      freightChargePaise: Math.max(0, Math.round(freightRupees * 100)),
      estimatedDeliveryDays: eta,
    };
  }

  async createOrderAndAssignAwb(
    input: CreateShiprocketShipmentInput,
  ): Promise<CreateShiprocketShipmentResult> {
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new Error("amountPaise must be a positive integer");
    }

    const amountRupees = Number((input.amountPaise / 100).toFixed(2));
    const [firstName, ...restName] = input.buyerName.trim().split(/\s+/);
    const lastName = restName.join(" ") || ".";

    const orderPayload = {
      order_id: input.referenceId,
      order_date: formatShiprocketDate(input.orderDateIso),
      pickup_location: input.pickupLocation,
      billing_customer_name: firstName || "Buyer",
      billing_last_name: lastName,
      billing_address: input.buyerAddress.line1,
      billing_address_2: input.buyerAddress.line2 ?? "",
      billing_city: input.buyerAddress.city,
      billing_pincode: input.buyerAddress.pincode,
      billing_state: input.buyerAddress.state,
      billing_country: "India",
      billing_email: `${input.referenceId.toLowerCase()}@orders.boli.in`,
      billing_phone: normalizePhone10(input.buyerPhone),
      shipping_is_billing: true,
      order_items: [
        {
          name: input.itemTitle,
          sku: input.itemCode,
          units: 1,
          selling_price: amountRupees,
        },
      ],
      payment_method: "Prepaid",
      sub_total: amountRupees,
      length: 20,
      breadth: 15,
      height: 5,
      weight: input.weightKg ?? 0.5,
    };

    const createRes = await this.authedFetch("/orders/create/adhoc", {
      method: "POST",
      body: JSON.stringify(orderPayload),
    });

    if (!createRes.ok) {
      throw new ShiprocketApiError(
        `Shiprocket order creation failed with status ${createRes.status}`,
        createRes.status,
      );
    }

    const created = createOrderResponseSchema.parse(await createRes.json());

    const awbPayload: Record<string, unknown> = {
      shipment_id: created.shipment_id,
    };
    if (input.courierCompanyId) {
      awbPayload.courier_id = input.courierCompanyId;
    }

    const awbRes = await this.authedFetch("/courier/assign/awb", {
      method: "POST",
      body: JSON.stringify(awbPayload),
    });

    if (!awbRes.ok) {
      throw new ShiprocketApiError(
        `Shiprocket AWB assignment failed with status ${awbRes.status}`,
        awbRes.status,
      );
    }

    const awbParsed = assignAwbResponseSchema.parse(await awbRes.json());
    const awbCode = awbParsed.response?.data.awb_code;
    if (!awbCode) {
      throw new ShiprocketApiError("Shiprocket did not return an AWB code", 502);
    }

    return {
      shiprocketOrderId: created.order_id,
      shipmentId: created.shipment_id,
      awbCode,
      courierName: awbParsed.response?.data.courier_name ?? "Shiprocket Courier",
    };
  }
}