import { useEffect, useRef } from "react";

/** One visible product follows scroll, mouse hover or keyboard focus. */
export function useProductFocus(contentKey: string) {
  const root = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const collection = root.current;
    if (!collection) return;
    const cards = [...collection.querySelectorAll<HTMLElement>("[data-product-card]")];
    const visible = new Set<HTMLElement>();
    let active: HTMLElement | null = null;
    let frame = 0;
    let preferredX = window.innerWidth / 2;
    let pointer: { x: number; y: number } | null = null;
    const select = (card: HTMLElement | null) => {
      if (active === card) return;
      active?.removeAttribute("data-product-focus");
      active = card;
      active?.setAttribute("data-product-focus", "true");
    };
    const update = () => {
      frame = 0;
      if (document.hidden) { select(null); return; }
      const targetY = window.innerHeight * .56;
      let nearest: HTMLElement | null = null, hovered: HTMLElement | null = null, keyboard: HTMLElement | null = null;
      let best = Infinity, activeScore = Infinity;
      const focused = document.activeElement instanceof HTMLElement && document.activeElement.matches(":focus-visible")
        ? document.activeElement.closest<HTMLElement>("[data-product-card]") : null;
      for (const card of observer ? visible : cards) {
        const box = card.getBoundingClientRect();
        if (!box.width || !box.height || box.bottom < 100 || box.top > window.innerHeight - 30) continue;
        if (card === focused) keyboard = card;
        if (pointer && pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom) hovered = card;
        const score = Math.abs(box.top + box.height / 2 - targetY) + Math.abs(box.left + box.width / 2 - preferredX) * .2;
        if (card === active) activeScore = score;
        if (score < best) { best = score; nearest = card; }
      }
      // Small hysteresis avoids alternating rows at an exact centre boundary.
      if (active && activeScore < best + 18) nearest = active;
      select(hovered || keyboard || nearest);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const observer = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
      for (const entry of entries) entry.isIntersecting ? visible.add(entry.target as HTMLElement) : visible.delete(entry.target as HTMLElement);
      schedule();
    }, { threshold: 0 }) : null;
    cards.forEach(card => observer?.observe(card));
    const trackPointer = (event: PointerEvent) => {
      if (event.pointerType === "mouse" || event.pointerType === "pen") pointer = { x: event.clientX, y: event.clientY };
      else if (event.type === "pointerdown") { preferredX = event.clientX; pointer = null; }
      schedule();
    };
    const focusIn = () => {
      if (document.activeElement?.matches(":focus-visible")) pointer = null;
      schedule();
    };
    const leave = () => { pointer = null; schedule(); };
    const resize = () => { preferredX = window.innerWidth / 2; pointer = null; schedule(); };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("blur", leave);
    document.addEventListener("visibilitychange", schedule);
    collection.addEventListener("pointermove", trackPointer, { passive: true });
    collection.addEventListener("pointerover", trackPointer, { passive: true });
    collection.addEventListener("pointerdown", trackPointer, { passive: true });
    collection.addEventListener("pointerleave", leave);
    collection.addEventListener("focusin", focusIn);
    collection.addEventListener("focusout", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame); observer?.disconnect(); select(null);
      window.removeEventListener("scroll", schedule); window.removeEventListener("resize", resize); window.removeEventListener("blur", leave);
      document.removeEventListener("visibilitychange", schedule);
      collection.removeEventListener("pointermove", trackPointer); collection.removeEventListener("pointerover", trackPointer); collection.removeEventListener("pointerdown", trackPointer); collection.removeEventListener("pointerleave", leave);
      collection.removeEventListener("focusin", focusIn); collection.removeEventListener("focusout", schedule);
    };
  }, [contentKey]);
  return root;
}
