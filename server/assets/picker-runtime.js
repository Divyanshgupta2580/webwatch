/*
 * WebWatch visual picker — injected into the page inside the headless browser (never into the dashboard).
 * Exposes window.__ww with helpers that turn clicks on the screenshot into CSS selectors.
 * Plain JavaScript on purpose: it is injected verbatim with no build step.
 */
(() => {
  if (window.__ww) return;

  const PRICE = /(?:[$€£¥₹₩]|US\$|C\$|A\$|USD|EUR|GBP|CAD|AUD)\s?\d|\d[\d.,]*\s?(?:[$€£¥₹]|USD|EUR|GBP|kr|zł|Kč|CHF)/;
  const OOS = /sold\s*out|out\s*of\s*stock|unavailable|notify me/i;
  const SEMANTIC = /product|card|item|tile|grid|listing|result|price|title|name/i;
  const STATE = /^(is-|has-|js-)|active|hover|focus|selected|current|open|visible|hidden|lazy|loaded|animate|transition|fade/i;

  // Hashed / generated class names (CSS-in-JS, CSS modules) change between deploys — never use them.
  function unstable(c) {
    return (
      STATE.test(c) ||
      /^(css|sc|jsx|emotion|svelte|tw)-/.test(c) ||
      /\d{2,}/.test(c) ||
      /-[a-z]*[A-Z][a-zA-Z]*$/.test(c) || // sc-bdVaJa
      /__(?=[A-Za-z0-9_-]*[0-9A-Z])[A-Za-z0-9_-]{5,}$/.test(c) || // Module_title__a1B2c (but keep BEM like card__title)
      c.length > 40
    );
  }

  function goodClasses(el) {
    const cs = [...el.classList].filter((c) => !unstable(c));
    cs.sort((a, b) => Number(SEMANTIC.test(b)) - Number(SEMANTIC.test(a)));
    return cs.slice(0, 2);
  }

  function simple(el) {
    const tag = el.tagName.toLowerCase();
    const cs = goodClasses(el);
    return cs.length ? tag + cs.map((c) => "." + CSS.escape(c)).join("") : tag;
  }

  function count(selector, root) {
    try {
      return (root || document).querySelectorAll(selector).length;
    } catch {
      return 0;
    }
  }

  /** Selector for "elements like this one" across the page. */
  function structural(el) {
    let s = simple(el);
    let cur = el;
    // A bare tag ("div") matches far too much — anchor it under classed ancestors.
    for (let i = 0; i < 3 && !el.classList.length && cur.parentElement && cur.parentElement !== document.body; i++) {
      cur = cur.parentElement;
      s = simple(cur) + " > " + s;
      if (goodClasses(cur).length) break;
    }
    return s;
  }

  /** Shortest selector, relative to `root`, whose first match inside root is `el`. */
  function relative(el, root) {
    if (el === root) return "";
    const parts = [];
    for (let cur = el; cur && cur !== root; cur = cur.parentElement) parts.unshift(simple(cur));
    for (let n = 1; n <= parts.length; n++) {
      const s = parts.slice(parts.length - n).join(" ");
      try {
        if (root.querySelector(s) === el) return s;
      } catch {
        /* keep trying */
      }
    }
    return parts.join(" > ");
  }

  function box(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height };
  }

  /** Element at page coordinates (scrolls so the point is in the viewport). */
  function at(x, y) {
    window.scrollTo(0, Math.max(0, y - window.innerHeight / 2));
    return document.elementFromPoint(x - window.scrollX, y - window.scrollY);
  }

  const text = (el) => ((el && (el.innerText || el.textContent)) || "").replace(/\s+/g, " ").trim();

  function linkOf(item, linkSelector) {
    if (linkSelector) return item.querySelector(linkSelector);
    return item.matches("a[href]") ? item : item.querySelector("a[href]");
  }

  /** Candidate "product card" levels for a click, from the clicked element outwards. */
  function candidates(x, y) {
    let el = at(x, y);
    const levels = [];
    for (let depth = 0; el && el !== document.body && el !== document.documentElement && depth < 10; depth++, el = el.parentElement) {
      const selector = structural(el);
      let list = [];
      try {
        list = [...document.querySelectorAll(selector)];
      } catch {
        continue;
      }
      const t = text(el);
      levels.push({
        selector,
        count: list.length,
        hasLink: !!linkOf(el),
        hasPrice: PRICE.test(t),
        sample: t.slice(0, 140),
        boxes: list.slice(0, 500).map(box),
      });
    }
    // Best guess: the closest repeated element that has both a link and a price.
    let best = levels.findIndex((c) => c.count >= 2 && c.hasLink && c.hasPrice);
    if (best < 0) best = levels.findIndex((c) => c.count >= 2 && c.hasLink);
    if (best < 0) best = levels.findIndex((c) => c.count >= 2);
    best = Math.max(0, best);
    // Wrappers that match the same number of elements are the same cards, just bigger (they include the image) — prefer the outermost.
    while (best + 1 < levels.length && levels[best + 1].count === levels[best].count && levels[best].count >= 2) best++;
    return { levels, best };
  }

  /** Guess title / price / image / link / stock selectors inside the first card. */
  function detectFields(itemSelector) {
    const items = [...document.querySelectorAll(itemSelector)];
    const item = items.find((i) => PRICE.test(text(i))) || items[0];
    if (!item) return {};
    const all = [...item.querySelectorAll("*")];
    const out = {};

    const priceEls = all.filter((e) => PRICE.test(text(e)) && text(e).length < 40 && ![...e.children].some((c) => PRICE.test(text(c))));
    const isOld = (e) => !!e.closest("s, del, strike") || /compare|was|old|regular|strike|original/i.test(e.className || "");
    const price = priceEls.find((e) => !isOld(e) && /sale|current|now|final/i.test(e.className || "")) || priceEls.find((e) => !isOld(e)) || priceEls[0];
    if (price) out.priceSelector = relative(price, item);

    const titleCandidates = [
      ...item.querySelectorAll("h1,h2,h3,h4,h5,h6,[class*=title i],[class*=name i],[itemprop=name]"),
      ...item.querySelectorAll("a[href]"),
    ];
    const title = titleCandidates.find((e) => {
      const t = text(e);
      return t.length >= 3 && t.length <= 200 && !PRICE.test(t);
    });
    if (title) out.titleSelector = relative(title, item);

    const img = item.querySelector("img");
    if (img) out.imageSelector = relative(img, item);
    const link = linkOf(item);
    if (link && link !== item) out.linkSelector = relative(link, item);

    const stock = all.find((e) => OOS.test(text(e)) && text(e).length < 40 && e.children.length === 0);
    if (stock) out.stockSelector = relative(stock, item);
    return out;
  }

  /** Clicked a field (title, price, stock…) inside a card. */
  function fieldAt(x, y, itemSelector) {
    const el = at(x, y);
    const item = el && el.closest(itemSelector);
    if (!item) return { error: "That isn't inside one of the highlighted products. Click inside a highlighted box." };
    const selector = relative(el, item) || ":scope";
    const samples = [...document.querySelectorAll(itemSelector)].slice(0, 3).map((i) => {
      try {
        return text(selector === ":scope" ? i : i.querySelector(selector)).slice(0, 80);
      } catch {
        return "";
      }
    });
    return { selector: selector === ":scope" ? "" : selector, samples, box: box(el) };
  }

  /** Clicked the "next page" link. */
  function nextLinkAt(x, y) {
    const el = at(x, y);
    const a = el && el.closest("a[href]");
    if (!a) return { error: "That isn't a link. Click the page's \"Next\" link or arrow." };
    if (a.rel === "next") return { selector: 'a[rel="next"]', href: a.href };
    let s = simple(a);
    for (let cur = a.parentElement, i = 0; count(s) > 1 && cur && cur !== document.body && i < 4; cur = cur.parentElement, i++) {
      s = simple(cur) + " " + s;
    }
    if (count(s) !== 1) return { error: "Couldn't pin down that link uniquely. Try clicking it again or skip this step." };
    return { selector: s, href: a.href, box: box(a) };
  }

  /** Every matching card with its box and the id WebWatch will use for it (the product link). */
  function items(itemSelector, linkSelector) {
    return [...document.querySelectorAll(itemSelector)].slice(0, 500).map((item, i) => {
      const a = linkOf(item, linkSelector);
      return { index: i, box: box(item), link: a ? a.href : null };
    });
  }

  /** Scroll through the page so lazy-loaded products and images appear. */
  async function preload(maxHeight) {
    for (let y = 0; y < Math.min(document.body.scrollHeight, maxHeight); y += window.innerHeight * 0.8) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  }

  window.__ww = { candidates, detectFields, fieldAt, nextLinkAt, items, preload };
})();
