import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { MarketingNav } from "@/components/marketing/marketing-nav";
import { contactHref, marketingConfig } from "@/components/marketing/config";
import Image from "next/image";
import { Mail, Smartphone } from "lucide-react";
import "../marketing.css";

export const metadata: Metadata = {
  title: "Our Mission | FaithForm",
  description: "We give pastors their time back. Every feature exists for one reason: fewer hours on admin, more hours on ministry.",
  openGraph: {
    title: "Our Mission | FaithForm",
    description: "We give pastors their time back. Every feature exists for one reason: fewer hours on admin, more hours on ministry.",
    type: "website",
  },
};

export default function MissionPage() {
  return (
    <div className="marketing">
      <a className="marketing-skip" href="#marketing-main">Skip to content</a>
      <MarketingNav onDark />
      <main id="marketing-main">
        <section className="marketing-mission marketing-mission-page" aria-labelledby="marketing-mission-title">
          <div className="marketing-container marketing-mission-back">
            <Link href="/" className="marketing-back-link"><ArrowLeft size={16} aria-hidden="true" /> Back to Home</Link>
          </div>
          <div className="marketing-container marketing-statement">
            <span className="marketing-eyebrow">Our mission</span>
            <h1 id="marketing-mission-title">Pastors were called to shepherd people, <em>not chase paperwork.</em></h1>
            <div className="marketing-statement-body">
              <p className="marketing-statement-lead">FaithForm takes the admin and follow-up off the pastor&apos;s plate. We install simple systems that run quietly in the background, welcoming every visitor, counting every service, keeping every team in step, and reporting what matters, so nothing falls through the cracks and no one has another tool to learn.</p>
              <p>Not more tech. Fewer tasks, fewer interruptions, and more hours for people, prayer, and leading the church.</p>
            </div>
            <p className="marketing-statement-kicker">Churches don&apos;t grow because they work harder. <em>They grow when the systems stop getting in the way.</em></p>
          </div>
          <div className="marketing-container marketing-stats" aria-label="Pastoral workload statistics from FaithForm's mission statement">
            <span className="marketing-eyebrow">The weight behind a busy week</span>
            <a className="marketing-stat marketing-stat-one" href="https://www.wnccumc.org/resourcedetail/5-shocking-realities-about-the-real-state-of-pastor-burnout-17392915" target="_blank" rel="noopener noreferrer" aria-label="Read the source for the pastor burnout-risk statistic"><span className="marketing-stat-number">40<span>%</span></span><div><p>pastors risk of burnout</p><small>4x higher than in 2015</small></div></a>
            <a className="marketing-stat marketing-stat-two" href="https://cbn.com/news/health/there-war-study-reveals-majority-pastors-extremely-stressed-overworked" target="_blank" rel="noopener noreferrer" aria-label="Read the source for the pastor stress statistic"><span className="marketing-stat-number">75<span>%</span></span><div><p>of pastors say they&apos;re extremely stressed</p></div></a>
            <a className="marketing-stat marketing-stat-three" href="https://cbn.com/news/health/there-war-study-reveals-majority-pastors-extremely-stressed-overworked" target="_blank" rel="noopener noreferrer" aria-label="Read the source for the pastor workload statistic"><span className="marketing-stat-number">55–75</span><div><p>Hours worked by 9 in 10 pastors</p></div></a>
          </div>
          <div className="marketing-mission-band"><div className="marketing-container marketing-mission-top"><span className="marketing-eyebrow">Our promise</span><h2>We Give Pastors<br /><em>Their Time Back.</em></h2><p>Every feature exists for one reason:<br /><strong>fewer hours on admin, more hours on ministry.</strong></p></div></div>
          <div className="marketing-container marketing-mission-cta">
            <a className="marketing-button marketing-button-gold" href={contactHref}>Click to Save Time <ArrowUpRight size={19} aria-hidden="true" /></a>
          </div>
        </section>
      </main>
      <footer className="marketing-footer"><div className="marketing-container marketing-footer-inner"><div className="marketing-footer-brand"><Image src="/faithform-logo.png" width={36} height={36} alt="" /><span>faithform</span></div><p>More time for what matters.</p><div className="marketing-footer-links"><Link href={marketingConfig.signIn}>Client Access</Link><a href={contactHref}><Mail size={15} aria-hidden="true" /> Contact</a><a href={`tel:${marketingConfig.contactPhone}`}><Smartphone size={15} aria-hidden="true" /> Call (502) 650-8301</a><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></div><span className="marketing-copyright">© {new Date().getFullYear()} FaithForm</span></div></footer>
    </div>
  );
}
