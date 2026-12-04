import { ArrowDown, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { contactHref } from "./config";

export function CurrentHero({ preview }: { preview: ReactNode }) {
  return (
    <section className="marketing-hero" aria-labelledby="marketing-hero-title">
      <div className="marketing-hero-noise" aria-hidden="true" />
      <div className="marketing-container marketing-hero-grid">
        <div className="marketing-hero-copy">
          <span className="marketing-eyebrow marketing-hero-eyebrow"><span className="marketing-eyebrow-line" /> As a pastor</span>
          <h1 id="marketing-hero-title">It&apos;s time to <em>stop punching</em> your computer.</h1>
          <p className="marketing-hero-deck">FaithForm handles your church&apos;s admin, so your time goes back to people, preparation, and ministry.</p>
          <div className="marketing-hero-actions">
            <a className="marketing-button marketing-button-navy marketing-button-cta-large" href={contactHref}>Click to Save Time <ArrowUpRight size={19} aria-hidden="true" /></a>
          </div>
        </div>
        <div className="marketing-hero-art" aria-label="FaithForm web dashboard for pastors">
          <div className="marketing-hero-orbit marketing-hero-orbit-one" aria-hidden="true" />
          <div className="marketing-hero-orbit marketing-hero-orbit-two" aria-hidden="true" />
          {preview}
        </div>
      </div>
    </section>
  );
}
