"use client";

import { useState } from "react";

import type { SectionComponentProps } from "@/lib/sites/contract";
import { SITE_RECENT_MESSAGES_LIMIT } from "@/lib/sites/sermon-media";
import type { SermonFeedContent } from "@/types/site";
import { formatLongDate } from "@/lib/sites/format";

import { Media, SectionHead, SectionShell } from "../primitives";
import { ResilientImage } from "../resilient-image";

/**
 * View only. The master definition lives in the sibling server module, because
 * everything exported from a "use client" file becomes a reference proxy on the
 * server -- the registry reading `.type` off it would throw at build time.
 */
export function SermonFeedView({ content, ctx }: SectionComponentProps<SermonFeedContent>) {
  const [selected, setSelected] = useState(0);

  const head = (
    <SectionHead
      eyebrow={content.eyebrow}
      headline={content.headline}
      link={content.link}
      align={content.align}
    />
  );

  if (content.items.length === 0) {
    return (
      <SectionShell surface={content.surface} anchor={ctx.anchor}>
        {head}
        <p className="site-empty">{content.emptyMessage}</p>
      </SectionShell>
    );
  }

  // The newest few only, so a church that streams every week never overflows
  // the page; "Show all" opens the full list on its own page.
  const items = content.items.slice(0, SITE_RECENT_MESSAGES_LIMIT);
  const hasMore = content.items.length > items.length;
  const featured = items[Math.min(selected, items.length - 1)];

  return (
    <SectionShell surface={content.surface} anchor={ctx.anchor}>
      {head}
      <div className="site-sermon-layout">
        <div>
          <div className="site-sermon-stage site-ph">
            {featured.thumbnail?.src ? (
              <ResilientImage
                src={featured.thumbnail.src}
                alt=""
                className="site-media"
                style={{ position: "absolute", inset: 0 }}
              />
            ) : null}
            {featured.videoUrl ? (
              <a
                className="site-play"
                href={featured.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Watch ${featured.title}`}
              />
            ) : (
              <span className="site-play" aria-hidden="true" />
            )}
          </div>

          <div className="site-sermon-meta">
            {featured.series ? (
              <span className="site-sermon-series">{featured.series}</span>
            ) : null}
            {featured.series && featured.date ? (
              <span className="site-sermon-dot" />
            ) : null}
            {featured.date ? (
              <span className="site-sermon-date">{formatLongDate(featured.date) ?? featured.date}</span>
            ) : null}
          </div>
          <h3 className="site-sermon-title">{featured.title}</h3>
          {featured.speaker ? (
            <div className="site-sermon-speaker">{featured.speaker}</div>
          ) : null}
        </div>

        <div className="site-sermon-list">
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className="site-sermon-row"
              aria-current={index === selected}
              onClick={() => setSelected(index)}
            >
              <Media
                image={item.thumbnail ?? { src: null, alt: "", placeholder: "thumb" }}
                className="site-sermon-thumb"
              />
              <span style={{ minWidth: 0 }}>
                {item.series ? (
                  <span className="site-sermon-series" style={{ display: "block" }}>
                    {item.series}
                  </span>
                ) : null}
                <span className="site-sermon-row-title" style={{ display: "block" }}>
                  {item.title}
                </span>
                <span className="site-sermon-row-meta" style={{ display: "block" }}>
                  {[item.speaker, formatLongDate(item.date) ?? item.date].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          ))}
          {hasMore ? (
            <a className="site-sermon-all" href={content.allHref || "#"}>
              Show all<span className="sr-only"> messages</span>
              <span aria-hidden="true">→</span>
            </a>
          ) : null}
        </div>
      </div>
    </SectionShell>
  );
}
