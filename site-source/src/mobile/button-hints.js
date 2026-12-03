// تُدار جميع الأزرار والروابط من مستمع واحد لكل حدث، بما فيها نتائج البحث المضافة لاحقًا.
const controls = 'button, a[href], summary, [role="button"], input[type="button"], input[type="submit"], select';
const labels = new WeakMap();
const tooltip = document.createElement('div');
tooltip.className = 'button-hint';
tooltip.setAttribute('role', 'tooltip');
tooltip.hidden = true;
const topLayer = typeof tooltip.showPopover === 'function';
if (topLayer) tooltip.setAttribute('popover', 'manual');

let hold;
let current;
let scheduled;
let showTimer;
let hideTimer;
let suppressed;

function targetControl(node) {
  const element = node instanceof Element ? node.closest(controls) : null;
  return element && !element.matches(':disabled, [aria-disabled="true"]') ? element : null;
}

function labelFor(element) {
  const title = element.getAttribute('title');
  if (title) {
    labels.set(element, title);
    element.removeAttribute('title');
  }
  const labelledBy = element.getAttribute('aria-labelledby')?.trim().split(/\s+/)
    .map(id => document.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
  const label = element.getAttribute('aria-label') || labelledBy || labels.get(element)
    || (element instanceof HTMLInputElement ? element.value : element.textContent);
  return (label || '').replace(/\s+/g, ' ').trim();
}

function cancelScheduled() {
  clearTimeout(showTimer);
  scheduled = null;
}

function hide() {
  clearTimeout(hideTimer);
  if (!current) return;
  if (topLayer && tooltip.matches(':popover-open')) tooltip.hidePopover();
  tooltip.hidden = true;
  current = null;
}

function show(element, reason) {
  const label = labelFor(element);
  if (!element.isConnected || !label || !element.getClientRects().length) return false;
  hide();
  current = { element, reason };
  tooltip.textContent = label;
  (element.closest('dialog[open]') || document.body).append(tooltip);
  tooltip.style.setProperty('--hint-x', '0px');
  tooltip.style.setProperty('--hint-y', '0px');
  tooltip.hidden = false;
  if (topLayer) tooltip.showPopover();

  const button = element.getBoundingClientRect();
  const box = tooltip.getBoundingClientRect();
  const inset = 8;
  const gap = 7;
  const left = Math.max(inset,
    Math.min(innerWidth - box.width - inset, button.left + (button.width - box.width) / 2));
  const above = button.top - box.height - gap;
  const below = Math.min(innerHeight - box.height - inset, button.bottom + gap);
  tooltip.style.setProperty('--hint-x', Math.round(left) + 'px');
  tooltip.style.setProperty('--hint-y', Math.round(above >= inset ? above : Math.max(inset, below)) + 'px');
  return true;
}

function schedule(element, reason) {
  cancelScheduled();
  if (!element || !labelFor(element)) return;
  scheduled = element;
  showTimer = setTimeout(() => {
    scheduled = null;
    show(element, reason);
  }, 450);
}

function cancelHold() {
  if (hold) clearTimeout(hold.timer);
  hold = null;
}

document.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  cancelHold();
  cancelScheduled();
  hide();
  suppressed = null;
  const element = targetControl(event.target);
  if (!element) return;
  hold = { element, id: event.pointerId, x: event.clientX, y: event.clientY, shown: false };
  hold.timer = setTimeout(() => {
    if (hold?.element === element) hold.shown = show(element, 'hold');
  }, 550);
}, true);

document.addEventListener('pointermove', event => {
  if (hold?.id === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) {
    cancelHold();
    hide();
  }
}, { passive: true, capture: true });

function release(event) {
  if (hold?.id !== event.pointerId) return;
  if (hold.shown) {
    suppressed = hold.element;
    hideTimer = setTimeout(hide, 1700);
  }
  cancelHold();
}

document.addEventListener('pointerup', release, true);
document.addEventListener('pointercancel', event => {
  if (hold?.id !== event.pointerId) return;
  release(event);
}, true);
document.addEventListener('contextmenu', event => {
  const element = targetControl(event.target);
  if (element && (hold?.element === element || current?.reason === 'hold' && current.element === element)) {
    event.preventDefault();
  }
}, true);

document.addEventListener('click', event => {
  if (suppressed && event.detail !== 0 && targetControl(event.target) === suppressed) {
    suppressed = null;
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  hide();
}, true);

document.addEventListener('pointerover', event => {
  if (event.pointerType !== 'mouse' || hold || current?.reason === 'hold') return;
  const element = targetControl(event.target);
  if (element && element !== targetControl(event.relatedTarget)) schedule(element, 'hover');
}, true);

document.addEventListener('pointerout', event => {
  if (event.pointerType !== 'mouse') return;
  const element = targetControl(event.target);
  if (!element || element === targetControl(event.relatedTarget)) return;
  if (scheduled === element) cancelScheduled();
  if (current?.element === element && current.reason === 'hover') hide();
}, true);

document.addEventListener('focusin', event => {
  const element = targetControl(event.target);
  if (!hold && element?.matches(':focus-visible')) schedule(element, 'keyboard');
});
document.addEventListener('focusout', event => {
  if (scheduled === event.target) cancelScheduled();
  if (current?.element === event.target && current.reason === 'keyboard') hide();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    cancelScheduled();
    hide();
  }
}, true);

document.addEventListener('scroll', () => {
  cancelHold();
  cancelScheduled();
  hide();
}, { capture: true, passive: true });
window.addEventListener('resize', hide);
