import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";

/** Signs the member out of this browser. */
export const dynamic = "force-dynamic";

export async function POST() {
  const supabase = createClient();
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.json({ ok: true });
}
