// Scroll one container to show an element, without moving the page around it.
// Element.scrollIntoView scrolls every scrollable ancestor including the window,
// which made the whole page jump when a card or highlight was selected.
export function scrollWithin(
  container: HTMLElement | null,
  target: Element | null | undefined,
  mode: 'center' | 'nearest',
) {
  if (!container || !target) return;
  const box = container.getBoundingClientRect();
  const item = target.getBoundingClientRect();
  const margin = 12;
  let delta = 0;

  if (mode === 'center') {
    delta = item.top - box.top - (box.height - item.height) / 2;
  } else if (item.top < box.top + margin) {
    delta = item.top - box.top - margin;
  } else if (item.bottom > box.bottom - margin) {
    delta = item.bottom - box.bottom + margin;
  }
  if (delta) container.scrollBy({ top: delta, behavior: 'smooth' });
}
