import { getChurchBySlug } from "@/lib/queries/giving";
import { buildServiceIcs, getWatchService } from "@/lib/watch/schedule";
import { requestOrigin, resolveWatchSlug } from "@/lib/watch/request";

/** "Add to calendar": one public service as an .ics file. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = await resolveWatchSlug(request, url.searchParams.get("slug"));
  const eventId = url.searchParams.get("event") ?? "";
  const church = slug ? await getChurchBySlug(slug) : null;
  const service = church ? await getWatchService(church.churchId, eventId) : null;
  if (!church || !service) return new Response("Not found", { status: 404 });

  const basePath = url.searchParams.get("base");
  const watchPath = basePath && /^\/[\w\-/]{0,120}$/.test(basePath) ? basePath : `/live/${church.slug}`;
  const ics = buildServiceIcs({
    service,
    churchName: church.churchName,
    watchUrl: `${requestOrigin(request)}${watchPath}`,
  });
  const filename = `${service.title.replace(/[^\w -]+/g, "").trim().slice(0, 60) || "service"}.ics`;
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
