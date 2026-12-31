import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";
import { brand } from "../../shared/brand";
import { html, titles } from "../../docs/guide.md";
import { useSuite } from "../lib/suite";
import { useTitle } from "../lib/words";
import { Icon } from "../ui/icons";
import { AGAIN } from "./Welcome";

/** docs/guide.md, as a page. The same text is on GitHub. */
export function Guide() {
  const { me } = useSuite();
  const { hash } = useLocation();
  const box = useRef<HTMLElement>(null);
  useTitle("Guide");
  useEffect(() => {
    if (hash) box.current?.querySelector(`#${CSS.escape(hash.slice(1))}`)?.scrollIntoView();
  }, [hash]);
  return (
    <div className="app guide">
      <aside className="side">
        <div className="brand">{brand.name}</div>
        <Link className="btn" to="/"><Icon name="back" />Back to testing</Link>
        <nav aria-label="In this guide">
          {titles.map((t) => <Link key={t.id} to={`#${t.id}`} replace className={hash === `#${t.id}` ? "on" : undefined}><span dangerouslySetInnerHTML={{ __html: t.name }} /></Link>)}
        </nav>
        {me.owner && <Link className="btn" to={AGAIN}>Show the welcome again</Link>}
      </aside>
      <div className="page">
        <header className="top"><Link className="btn square back" to="/" aria-label="Back to testing"><Icon name="back" /></Link><h1>Guide</h1></header>
        <main ref={box}><article dangerouslySetInnerHTML={{ __html: html }} /></main>
      </div>
    </div>
  );
}
