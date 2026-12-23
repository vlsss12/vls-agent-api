import {mutate} from './merchant.mjs'
import { createHash } from "node:crypto";

// Nonce reservations are shared across isolates. No customer content or payment
// signature is stored. Reservations fail closed after crashes/unknown settlement.
export function paymentReservation(proof, now = Date.now()) {
  const a = proof.payload?.permit2Authorization;
  if (
    !a ||
    !/^0x[0-9a-fA-F]{40}$/.test(a.from ?? "") ||
    !/^\d{1,78}$/.test(a.nonce ?? "") ||
    !/^\d{1,12}$/.test(a.deadline ?? "")
  )
    throw new Error("Invalid payment authorization");
  const expiry = Number(a.deadline) * 1000;
  if (expiry <= now || expiry > now + 150000)
    throw new Error("Payment authorization has an invalid deadline");
  const key = createHash("sha256")
    .update(
      `${proof.accepted.network}:${proof.accepted.asset.toLowerCase()}:${a.from.toLowerCase()}:${BigInt(a.nonce)}`,
    )
    .digest("hex");
  return { key, expiry };
}

export async function reservePayment(namespace, proof) {
  const reservation = paymentReservation(proof);
  const object = namespace.get(namespace.idFromName(reservation.key));
  const result = await object.fetch("https://payment-guard.internal/reserve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiry: reservation.expiry }),
  });
  return result.status === 201;
}

export class PaymentGuard {
  constructor(ctx) {
    this.ctx = ctx;
  }
  async fetch(request) {
    const route = new URL(request.url).pathname;
    if(route.startsWith('/merchant/')&&request.method==='POST'){
       const result=await mutate(this.ctx.storage,route.slice(10),await request.json())
       return Response.json(result)
    }
    if (route === "/errors"  || route === "/error") {
      const day = new Date().toISOString().slice(0, 10);
      const failures = await this.ctx.storage.transaction(async (tx) => {
        const count = (await tx.get(day)) ?? 0;
        if (route === "/error") await tx.put(day, count + 1);
        return count;
      });
      return Response.json({ day, failures });
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const { expiry } = await request.json();
    if (
      !Number.isFinite(expiry) ||
      expiry <= Date.now() ||
      expiry > Date.now() + 150000
    )
      return new Response(null, { status: 400 });
    const reserved = await this.ctx.storage.transaction(async (tx) => {
      if (await tx.get("reserved")) return false;
      await tx.put("reserved", true);
      await tx.setAlarm(expiry + 60000);
      return true;
    });
    return new Response(null, { status: reserved ? 201 : 409 });
  }
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
