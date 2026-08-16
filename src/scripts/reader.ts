type NoteColor = "yellow" | "blue" | "green";

type SavedNote = {
	id: string;
	start: number;
	end: number;
	quote: string;
	section: string;
	color: NoteColor;
	note: string;
	createdAt: number;
};

type Located = { note: SavedNote; start: number; end: number };
type Selected = { start: number; end: number; quote: string; section: string };
type Heading = { element: HTMLHeadingElement; id: string; title: string; start: number };
type NotesFilter = "all" | "notes" | "highlights";

const COLORS: NoteColor[] = ["yellow", "blue", "green"];
const COLOR_VALUES: Record<NoteColor, string> = {
	yellow: "#f3cd5e",
	blue: "#73b7e8",
	green: "#6fcb9f",
};

const STORAGE_KEY = "learn-odin:overview-notes:v1";
const COLOR_KEY = "learn-odin:note-color:v1";
const DOCK_KEY = "learn-odin:notes-docked";
const OFFICIAL_ORIGIN = "https://odin-lang.org";
const OFFICIAL_OVERVIEW_PATH = "/docs/overview";

/** localStorage throws in some privacy modes; nothing here is worth crashing over. */
function store(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
		return true;
	} catch {
		return false;
	}
}

function read(key: string) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function need<T extends Element>(selector: string): T {
	const element = document.querySelector<T>(selector);
	if (!element) throw new Error(`Missing element: ${selector}`);
	return element;
}

const articleBody = need<HTMLElement>(".odin-article");
const readerDocument = need<HTMLElement>("#reader-document");
const readerSidebar = need<HTMLElement>("#reader-sidebar");
const notesSidebar = need<HTMLElement>("#notes-sidebar");
const toc = need<HTMLElement>("#overview-toc");
const scrim = need<HTMLElement>("#reader-scrim");
const progressBar = need<HTMLElement>("#reading-progress-bar");

const commandPalette = need<HTMLDialogElement>("#command-palette");
const searchInput = need<HTMLInputElement>("#command-search");
const searchSummary = need<HTMLElement>("#search-summary");
const searchResults = need<HTMLElement>("#search-results");
const searchGroupLabel = need<HTMLElement>("#search-group-label");

const selectionTools = need<HTMLElement>("#selection-tools");
const noteTooltip = need<HTMLElement>("#note-tooltip");
const notePopover = need<HTMLElement>("#note-popover");
const noteForm = need<HTMLFormElement>("#note-form");
const notePopoverTitle = need<HTMLElement>("#note-popover-title");
const noteQuote = need<HTMLElement>("#note-quote");
const noteText = need<HTMLTextAreaElement>("#note-text");
const deleteNoteButton = need<HTMLButtonElement>("#delete-note");

const notesList = need<HTMLElement>("#notes-list");
const notesEmpty = need<HTMLElement>("#notes-empty");
const notesEmptyTitle = need<HTMLElement>("#notes-empty-title");
const notesEmptyDetail = need<HTMLElement>("#notes-empty-detail");
const notesControls = need<HTMLElement>("#notes-controls");
const notesSearch = need<HTMLInputElement>("#notes-search");
const notesSort = need<HTMLSelectElement>("#notes-sort");
const notesSummary = need<HTMLElement>("#notes-results-summary");
const noteCount = need<HTMLElement>("#note-count");
const noteCountBadge = need<HTMLElement>("#note-count-badge");
const importInput = need<HTMLInputElement>("#import-notes");

const toast = need<HTMLElement>("#reader-toast");
const toastMessage = need<HTMLElement>("#toast-message");
const toastAction = need<HTMLButtonElement>("#toast-action");

const highlightRegistry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
const HighlightCtor = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;

let textNodes: { node: Text; start: number }[] = [];
const nodeStarts = new Map<Text, number>();
let articleText = "";
let headings: Heading[] = [];
let notes = loadNotes();
let located: Located[] = [];
let preferredColor = loadPreferredColor();
let filter: NotesFilter = "all";
let toastTimer = 0;
let flashTimer = 0;
const emptyDetailMarkup = notesEmptyDetail.innerHTML;

/* ---------------------------------------------------------------- content */

function prepareOfficialLinks() {
	articleBody.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((link) => {
		const href = link.getAttribute("href");
		if (!href) return;

		const target = new URL(href, OFFICIAL_ORIGIN);
		const path = target.pathname.replace(/\/$/, "");
		if (target.origin === OFFICIAL_ORIGIN && path === OFFICIAL_OVERVIEW_PATH && target.hash) {
			link.setAttribute("href", target.hash);
		} else if (href.startsWith("/")) {
			link.href = OFFICIAL_ORIGIN + href;
		}
	});
	articleBody.querySelectorAll<HTMLImageElement>('img[src^="/"]').forEach((image) => {
		image.src = OFFICIAL_ORIGIN + image.getAttribute("src");
	});
}

function buildTextIndex() {
	const walker = document.createTreeWalker(articleBody, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
		nodeStarts.set(node, articleText.length);
		textNodes.push({ node, start: articleText.length });
		articleText += node.data;
	}
}

function headingTitle(heading: Element) {
	const copy = heading.cloneNode(true) as HTMLElement;
	copy.querySelectorAll('a[href^="#"]').forEach((anchor) => anchor.remove());
	return copy.textContent?.trim() ?? "";
}

function buildHeadingIndex() {
	headings = [...articleBody.querySelectorAll<HTMLHeadingElement>("h2, h3, h4, h5")].map((element) => ({
		element,
		id: element.id,
		title: headingTitle(element),
		start: offsetOfNode(element),
	}));
}

/**
 * The index is a snapshot: text added later (copy button labels) is not in it,
 * so lookups always skip unknown text nodes rather than guessing an offset.
 */
function firstIndexedTextFrom(node: Node): Text | null {
	if (node.nodeType === Node.TEXT_NODE && nodeStarts.has(node as Text)) return node as Text;
	const walker = document.createTreeWalker(articleBody, NodeFilter.SHOW_TEXT);
	walker.currentNode = node;
	for (let next = walker.nextNode() as Text | null; next; next = walker.nextNode() as Text | null) {
		if (nodeStarts.has(next)) return next;
	}
	return null;
}

function lastIndexedTextWithin(node: Node): Text | null {
	if (node.nodeType === Node.TEXT_NODE) return nodeStarts.has(node as Text) ? (node as Text) : null;
	const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
	let last: Text | null = null;
	for (let next = walker.nextNode() as Text | null; next; next = walker.nextNode() as Text | null) {
		if (nodeStarts.has(next)) last = next;
	}
	return last;
}

/** Article-text offset where a node's content begins. */
function offsetOfNode(node: Node): number {
	const text = firstIndexedTextFrom(node);
	return text ? (nodeStarts.get(text) ?? 0) : articleText.length;
}

/** Index of the last item whose `start` is <= offset, or -1. */
function lastAtOrBefore(items: { start: number }[], offset: number) {
	let low = 0;
	let high = items.length - 1;
	let found = -1;
	while (low <= high) {
		const mid = (low + high) >> 1;
		if (items[mid].start <= offset) {
			found = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return found;
}

function headingAt(offset: number) {
	return headings[lastAtOrBefore(headings, offset)] ?? null;
}

/* ------------------------------------------------------------ text ranges */

function pointAt(offset: number, preferEnd = false) {
	const bounded = Math.max(0, Math.min(offset, articleText.length));
	let index = lastAtOrBefore(textNodes, bounded);
	if (index < 0) index = 0;
	// A boundary that lands exactly between two nodes belongs to the earlier
	// one when it closes a range, and to the later one when it opens one.
	if (preferEnd && index > 0 && textNodes[index].start === bounded) index -= 1;
	const entry = textNodes[index];
	if (!entry) return null;
	return { node: entry.node, offset: Math.max(0, Math.min(bounded - entry.start, entry.node.length)) };
}

function rangeOf(start: number, end: number) {
	const from = pointAt(start);
	const to = pointAt(end, true);
	if (!from || !to || end <= start) return null;
	try {
		const range = document.createRange();
		range.setStart(from.node, from.offset);
		range.setEnd(to.node, to.offset);
		return range;
	} catch {
		return null;
	}
}

/** The range's own box, falling back to its element when it measures empty. */
function rectOfRange(range: Range): DOMRect | null {
	const rect = range.getBoundingClientRect();
	if (rect.width || rect.height) return rect;
	return range.startContainer.parentElement?.getBoundingClientRect() ?? null;
}

/* ---------------------------------------------------------------- scrolling */

/** Gutter the sticky header reserves, mirroring `scroll-padding-top`. */
function headerGutter() {
	const raw = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
	return Number.isFinite(raw) ? raw : 0;
}

/** Page offset that puts `rect` where we want it, clamped to the document. */
function scrollTargetFor(rect: DOMRect, center: boolean) {
	const gutter = headerGutter();
	const room = Math.max(0, innerHeight - gutter);
	const wanted = center ? gutter + Math.max(0, (room - Math.min(rect.height, room)) / 2) : gutter;
	const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
	return Math.max(0, Math.min(max, scrollY + rect.top - wanted));
}

let flashedHeading: HTMLElement | null = null;

/** Blink a heading so the eye catches it, with none of a focus ring's stickiness. */
function flashHeading(heading: HTMLElement) {
	flashedHeading?.classList.remove("is-flashing");
	heading.classList.remove("is-flashing");
	void heading.offsetWidth; // Restart the animation when the same heading repeats.
	heading.classList.add("is-flashing");
	flashedHeading = heading;
	heading.addEventListener("animationend", () => heading.classList.remove("is-flashing"), { once: true });
}

/**
 * Jump a live target into view, re-measuring until it lands.
 *
 * The jump is instant on purpose: animating across the guide is slow and, worse,
 * anything that reflows on the way leaves the target short of where it was
 * aimed. Landing takes a couple of measure-and-correct passes because a long
 * jump can itself change the layout above the target.
 */
function reveal(measure: () => DOMRect | null, center: boolean) {
	const step = () => {
		const rect = measure();
		if (!rect) return false;
		const top = scrollTargetFor(rect, center);
		// Within a pixel or two is landed; any gap left is the page's own limit.
		if (Math.abs(top - scrollY) < 2) return false;
		window.scrollTo({ top, behavior: "auto" });
		return true;
	};
	for (let pass = 0; pass < 3 && step(); pass += 1);
	// One deferred pass in case the jump itself shifted anything.
	requestAnimationFrame(() => step());
}

/** Article-text offset for a DOM range boundary, or null when it is outside the index. */
function offsetOfBoundary(container: Node, offset: number): number | null {
	if (container.nodeType === Node.TEXT_NODE) {
		const start = nodeStarts.get(container as Text);
		return start === undefined ? null : start + Math.max(0, Math.min(offset, container.textContent?.length ?? 0));
	}

	const after = container.childNodes[offset];
	const following = after && firstIndexedTextFrom(after);
	if (following) return nodeStarts.get(following) ?? null;

	// Nothing indexed after the boundary: fall back to the end of what precedes it.
	const before = offset > 0 ? container.childNodes[offset - 1] : container;
	const preceding = before && lastIndexedTextWithin(before);
	const start = preceding ? nodeStarts.get(preceding) : undefined;
	return start === undefined || !preceding ? null : start + preceding.length;
}

function offsetsOfRange(range: Range) {
	if (!articleBody.contains(range.startContainer) || !articleBody.contains(range.endContainer)) return null;
	const rawStart = offsetOfBoundary(range.startContainer, range.startOffset);
	const rawEnd = offsetOfBoundary(range.endContainer, range.endOffset);
	if (rawStart === null || rawEnd === null || rawEnd <= rawStart) return null;

	const slice = articleText.slice(rawStart, rawEnd);
	const start = rawStart + (slice.match(/^\s*/)?.[0].length ?? 0);
	const end = rawEnd - (slice.match(/\s*$/)?.[0].length ?? 0);
	const quote = articleText.slice(start, end);
	return quote ? { start, end, quote } : null;
}

function offsetAtPoint(x: number, y: number) {
	const api = document as unknown as {
		caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
		caretRangeFromPoint?: (x: number, y: number) => Range | null;
	};
	const position = api.caretPositionFromPoint?.(x, y);
	if (position && articleBody.contains(position.offsetNode)) {
		return offsetOfBoundary(position.offsetNode, position.offset);
	}
	const range = api.caretRangeFromPoint?.(x, y);
	if (range && articleBody.contains(range.startContainer)) {
		return offsetOfBoundary(range.startContainer, range.startOffset);
	}
	return null;
}

/* ----------------------------------------------------------------- notes */

/**
 * Notes store the offsets they were made at. The guide is static, so those are
 * almost always still correct; if the text shifted, fall back to the nearest
 * verbatim occurrence of the quote.
 */
function locate(note: SavedNote) {
	if (articleText.slice(note.start, note.end) === note.quote) {
		return { note, start: note.start, end: note.end };
	}
	let best = -1;
	for (let at = articleText.indexOf(note.quote); at !== -1; at = articleText.indexOf(note.quote, at + 1)) {
		if (best === -1 || Math.abs(at - note.start) < Math.abs(best - note.start)) best = at;
	}
	return best === -1 ? null : { note, start: best, end: best + note.quote.length };
}

function noteAt(offset: number | null): Located | null {
	if (offset === null) return null;
	const index = lastAtOrBefore(located, offset);
	const hit = located[index];
	return hit && offset < hit.end ? hit : null;
}

function normalizeNote(value: unknown): SavedNote | null {
	if (!value || typeof value !== "object") return null;
	const raw = value as Record<string, unknown>;
	const { id, start, end, quote, color } = raw;
	if (
		typeof id !== "string" || !id ||
		typeof quote !== "string" || !quote ||
		typeof start !== "number" || !Number.isFinite(start) ||
		typeof end !== "number" || end <= start ||
		!COLORS.includes(color as NoteColor)
	) return null;

	return {
		id,
		start,
		end,
		quote,
		section: typeof raw.section === "string" && raw.section ? raw.section : "Introduction",
		color: color as NoteColor,
		note: typeof raw.note === "string" ? raw.note : "",
		createdAt: typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
	};
}

function normalizeNotes(value: unknown): SavedNote[] {
	return Array.isArray(value) ? value.flatMap((item) => normalizeNote(item) ?? []) : [];
}

function loadNotes(): SavedNote[] {
	try {
		return normalizeNotes(JSON.parse(read(STORAGE_KEY) ?? "[]"));
	} catch {
		return [];
	}
}

function loadPreferredColor(): NoteColor {
	const stored = read(COLOR_KEY);
	return COLORS.includes(stored as NoteColor) ? (stored as NoteColor) : "yellow";
}

function save() {
	if (!store(STORAGE_KEY, JSON.stringify(notes))) showToast("Notes could not be saved in this browser.");
	render();
}

function setPreferredColor(color: NoteColor) {
	preferredColor = color;
	store(COLOR_KEY, color);
}

function addNote(selection: Selected, text: string, color: NoteColor) {
	const note: SavedNote = {
		id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
		...selection,
		note: text.trim(),
		color,
		createdAt: Date.now(),
	};
	notes.unshift(note);
	setPreferredColor(color);
	save();
	return note;
}

function deleteNote(note: SavedNote) {
	const index = notes.indexOf(note);
	if (index < 0) return;
	notes.splice(index, 1);
	save();
	showToast("Deleted.", {
		label: "Undo",
		duration: 6000,
		action: () => {
			notes.splice(Math.min(index, notes.length), 0, note);
			save();
		},
	});
}

/* ------------------------------------------------------------- rendering */

function setHighlight(name: string, ranges: Range[]) {
	if (!highlightRegistry || !HighlightCtor) return;
	if (ranges.length) highlightRegistry.set(name, new HighlightCtor(...ranges));
	else highlightRegistry.delete(name);
}

function renderHighlights() {
	const byColor: Record<NoteColor, Range[]> = { yellow: [], blue: [], green: [] };
	for (const { note, start, end } of located) {
		const range = rangeOf(start, end);
		if (range) byColor[note.color].push(range);
	}
	for (const color of COLORS) setHighlight(`note-${color}`, byColor[color]);
}

const markerObserver = new IntersectionObserver(
	(entries) => {
		for (const entry of entries) {
			(entry.target as HTMLElement).dataset.onscreen = String(entry.isIntersecting);
		}
		syncCurrentCard();
	},
	{ rootMargin: "-25% 0px -55% 0px" },
);

function renderMarkers() {
	articleBody.querySelectorAll(".note-marker").forEach((marker) => marker.remove());
	articleBody.querySelectorAll(".note-anchor-host").forEach((host) => host.classList.remove("note-anchor-host"));
	markerObserver.disconnect();

	const perHost = new Map<HTMLElement, number>();
	for (const { note, start, end } of located) {
		const anchor = rangeOf(start, end)?.startContainer.parentElement;
		if (!anchor) continue;
		const host = anchor.closest<HTMLElement>(".highlight, p, li, blockquote, h2, h3, h4, h5, td, th") ?? anchor;
		host.classList.add("note-anchor-host");
		const stack = perHost.get(host) ?? 0;
		perHost.set(host, stack + 1);

		const marker = document.createElement("button");
		marker.type = "button";
		marker.className = `note-marker${note.note ? " has-note" : ""}`;
		marker.dataset.noteId = note.id;
		marker.style.setProperty("--note-color", COLOR_VALUES[note.color]);
		marker.style.setProperty("--marker-index", String(stack));
		marker.title = note.note || "Highlight";
		marker.setAttribute("aria-label", note.note ? `Edit note in ${note.section}` : `Edit highlight in ${note.section}`);
		if (note.note) {
			marker.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l3 3v15H6z"/><path d="M9 10h6M9 14h6"/></svg>';
		}
		marker.addEventListener("click", () => openEditor(note, () => marker.getBoundingClientRect()));
		host.append(marker);
		markerObserver.observe(marker);
	}
}

function renderTocCounts() {
	toc.querySelectorAll(".toc-count").forEach((badge) => badge.remove());
	const counts = new Map<string, number>();
	for (const { start } of located) {
		const heading = headingAt(start);
		if (heading) counts.set(heading.id, (counts.get(heading.id) ?? 0) + 1);
	}
	for (const [id, count] of counts) {
		const link = toc.querySelector<HTMLAnchorElement>(`a[data-heading-id="${CSS.escape(id)}"]`);
		if (!link) continue;
		const badge = document.createElement("span");
		badge.className = "toc-count";
		badge.textContent = String(count);
		badge.title = `${count} annotation${count === 1 ? "" : "s"}`;
		link.append(badge);
	}
}

function relativeDate(timestamp: number) {
	const minutes = Math.round((timestamp - Date.now()) / 60000);
	const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
	if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
	if (Math.abs(minutes) < 60 * 24) return format.format(Math.round(minutes / 60), "hour");
	if (Math.abs(minutes) < 60 * 24 * 7) return format.format(Math.round(minutes / 1440), "day");
	return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(timestamp);
}

function visibleNotes() {
	const query = notesSearch.value.trim().toLocaleLowerCase();
	const matches = notes.filter((note) => {
		if (filter === "notes" && !note.note) return false;
		if (filter === "highlights" && note.note) return false;
		return !query || `${note.section}\n${note.quote}\n${note.note}`.toLocaleLowerCase().includes(query);
	});

	const order = notesSort.value;
	const position = new Map(located.map(({ note, start }) => [note.id, start]));
	return matches.sort((a, b) => {
		if (order === "oldest") return a.createdAt - b.createdAt;
		if (order === "newest") return b.createdAt - a.createdAt;
		return (position.get(a.id) ?? a.start) - (position.get(b.id) ?? b.start);
	});
}

function noteCard(note: SavedNote, attached: boolean) {
	const card = document.createElement("article");
	card.className = `note-card ${note.note ? "has-note" : "is-highlight"}${attached ? "" : " is-orphaned"}`;
	card.dataset.noteId = note.id;
	card.style.setProperty("--note-color", COLOR_VALUES[note.color]);

	const jump = document.createElement("button");
	jump.type = "button";
	jump.className = "note-card-jump";
	jump.setAttribute("aria-label", attached ? `Go to ${note.section}` : `${note.section} — passage not found`);
	jump.title = attached ? "Jump to this passage" : "This passage is no longer in the guide";

	const meta = document.createElement("span");
	meta.className = "note-card-meta";
	const section = document.createElement("span");
	section.className = "note-card-section";
	section.textContent = note.section;
	const date = document.createElement("time");
	date.className = "note-card-date";
	date.dateTime = new Date(note.createdAt).toISOString();
	date.textContent = relativeDate(note.createdAt);
	meta.append(section, date);

	const quote = document.createElement("span");
	quote.className = "note-card-quote";
	quote.textContent = note.quote;
	jump.append(meta, quote);

	if (note.note) {
		const body = document.createElement("span");
		body.className = "note-card-text";
		body.textContent = note.note;
		jump.append(body);
	}
	if (!attached) {
		const warning = document.createElement("span");
		warning.className = "note-card-warning";
		warning.textContent = "Passage no longer found";
		jump.append(warning);
	}
	jump.addEventListener("click", () => revealNote(note));

	const actions = document.createElement("div");
	actions.className = "note-card-actions";
	const edit = document.createElement("button");
	edit.type = "button";
	edit.textContent = note.note ? "Edit" : "Add note";
	edit.addEventListener("click", () => openEditor(note, () => card.getBoundingClientRect()));
	const remove = document.createElement("button");
	remove.type = "button";
	remove.className = "delete-note";
	remove.textContent = "Delete";
	remove.addEventListener("click", () => deleteNote(note));
	actions.append(edit, remove);

	card.append(jump, actions);
	return card;
}

function render() {
	located = notes.flatMap((note) => locate(note) ?? []).sort((a, b) => a.start - b.start);
	const attached = new Set(located.map(({ note }) => note.id));

	const shown = visibleNotes();
	notesList.replaceChildren(...shown.map((note) => noteCard(note, attached.has(note.id))));

	const filtering = Boolean(notesSearch.value.trim()) || filter !== "all";
	notesEmpty.hidden = shown.length > 0;
	notesEmptyTitle.textContent = notes.length ? "No matches" : "Nothing saved yet";
	if (notes.length) notesEmptyDetail.textContent = "Try a different filter or search term.";
	else notesEmptyDetail.innerHTML = emptyDetailMarkup;
	notesControls.hidden = notes.length === 0;
	notesSummary.textContent = filtering ? `${shown.length} of ${notes.length}` : "";
	noteCount.textContent = String(notes.length);
	noteCountBadge.textContent = String(notes.length);
	noteCountBadge.hidden = notes.length === 0;

	renderHighlights();
	renderMarkers();
	renderTocCounts();
	syncCurrentCard();
}

function syncCurrentCard() {
	const onscreen = articleBody.querySelector<HTMLElement>('.note-marker[data-onscreen="true"]');
	const currentId = onscreen?.dataset.noteId;
	notesList.querySelectorAll(".note-card.is-current").forEach((card) => card.classList.remove("is-current"));
	if (!currentId) return;
	notesList.querySelector(`.note-card[data-note-id="${CSS.escape(currentId)}"]`)?.classList.add("is-current");
}

function revealNote(note: SavedNote) {
	const hit = located.find((item) => item.note.id === note.id);
	const range = hit && rangeOf(hit.start, hit.end);
	if (!range) {
		showToast("That passage is no longer in the guide.");
		return;
	}
	if (!isDocked()) closePanels(false);
	reveal(() => rectOfRange(range), true);
	setHighlight("active-note", [range]);
	window.clearTimeout(flashTimer);
	flashTimer = window.setTimeout(() => setHighlight("active-note", []), 1600);
}

/* ---------------------------------------------------------- note editor */

type RectSource = () => DOMRect | null;

let editingNote: SavedNote | null = null;
let pendingSelection: Selected | null = null;
let anchorRect: RectSource | null = null;
let returnFocusTo: HTMLElement | null = null;

/** Place a floating element beside a rect, flipping and clamping to the viewport. */
function place(element: HTMLElement, rect: DOMRect | null) {
	if (!rect) return;
	const { offsetWidth: width, offsetHeight: height } = element;
	const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), innerWidth - width - 8);
	const above = rect.top - height - 10;
	const top = above >= 70 ? above : Math.min(innerHeight - height - 8, rect.bottom + 10);
	element.style.left = `${Math.max(8, left)}px`;
	element.style.top = `${Math.max(8, top)}px`;
}

function openEditor(target: SavedNote | Selected, rect: RectSource) {
	hideTooltip();
	hideSelectionTools();
	returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : readerDocument;

	const existing = "id" in target ? target : null;
	editingNote = existing;
	pendingSelection = existing ? null : (target as Selected);
	anchorRect = rect;

	const color = existing?.color ?? preferredColor;
	notePopoverTitle.textContent = existing ? (existing.note ? "Edit note" : "Add a note") : "New note";
	noteQuote.textContent = target.quote;
	noteText.value = existing?.note ?? "";
	need<HTMLInputElement>(`#note-form input[value="${color}"]`).checked = true;
	notePopover.style.setProperty("--note-color", COLOR_VALUES[color]);
	deleteNoteButton.hidden = !existing;

	notePopover.hidden = false;
	place(notePopover, rect());
	noteText.focus();
	noteText.select();
}

function closeEditor() {
	if (notePopover.hidden) return;
	const hadFocus = notePopover.contains(document.activeElement);
	const target = returnFocusTo?.isConnected ? returnFocusTo : readerDocument;
	notePopover.hidden = true;
	editingNote = null;
	pendingSelection = null;
	anchorRect = null;
	returnFocusTo = null;
	if (hadFocus) target.focus({ preventScroll: true });
}

function selectedColor(): NoteColor {
	return (new FormData(noteForm).get("note-color") as NoteColor) ?? preferredColor;
}

noteForm.addEventListener("change", () => notePopover.style.setProperty("--note-color", COLOR_VALUES[selectedColor()]));

noteForm.addEventListener("submit", (event) => {
	event.preventDefault();
	const color = selectedColor();
	const text = noteText.value;
	if (editingNote) {
		editingNote.note = text.trim();
		editingNote.color = color;
		setPreferredColor(color);
		save();
		showToast(text.trim() ? "Note updated." : "Saved as a highlight.");
	} else if (pendingSelection) {
		addNote(pendingSelection, text, color);
		clearSelection();
		showToast(text.trim() ? "Note saved." : "Highlight saved.");
	}
	closeEditor();
});

noteText.addEventListener("keydown", (event) => {
	if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
		event.preventDefault();
		noteForm.requestSubmit();
	}
});

deleteNoteButton.addEventListener("click", () => {
	const note = editingNote;
	closeEditor();
	if (note) deleteNote(note);
});

need("#close-note-popover").addEventListener("click", closeEditor);

/* --------------------------------------------------------- selection UI */

/**
 * Clicking the toolbar can collapse the browser selection, so the last live
 * selection is captured while it still exists and reused by the actions.
 */
let armedSelection: Selected | null = null;
let armedRect: DOMRect | null = null;

function hideSelectionTools() {
	selectionTools.hidden = true;
}

function liveSelection(): Selected | null {
	const selection = window.getSelection();
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
	const range = selection.getRangeAt(0);
	const offsets = offsetsOfRange(range);
	if (!offsets) return null;
	armedSelection = { ...offsets, section: headingAt(offsets.start)?.title ?? "Introduction" };
	armedRect = range.getBoundingClientRect();
	return armedSelection;
}

function clearSelection() {
	window.getSelection()?.removeAllRanges();
	armedSelection = null;
	hideSelectionTools();
}

function showSelectionTools() {
	if (!notePopover.hidden) return;
	if (!liveSelection()) {
		hideSelectionTools();
		return;
	}
	selectionTools.hidden = false;
	place(selectionTools, armedRect);
}

articleBody.addEventListener("pointerup", () => setTimeout(showSelectionTools));
articleBody.addEventListener("keyup", (event) => {
	if (event.key === "Shift" || event.key.startsWith("Arrow")) setTimeout(showSelectionTools);
});

// Keep the text selection alive when the toolbar itself is pressed.
selectionTools.addEventListener("pointerdown", (event) => event.preventDefault());

selectionTools.querySelectorAll<HTMLButtonElement>("[data-highlight-color]").forEach((button) => {
	button.addEventListener("click", () => {
		if (!armedSelection) return;
		addNote(armedSelection, "", button.dataset.highlightColor as NoteColor);
		clearSelection();
		showToast("Highlight saved.");
	});
});

need("[data-selection-action='note']").addEventListener("click", () => {
	const selection = armedSelection;
	const rect = armedRect;
	if (selection && rect) openEditor(selection, () => rect);
});

need("[data-selection-action='copy']").addEventListener("click", async () => {
	if (!armedSelection) return;
	const quote = armedSelection.quote;
	clearSelection();
	try {
		await navigator.clipboard.writeText(quote);
		showToast("Copied.");
	} catch {
		showToast("Could not copy.");
	}
});

selectionTools.addEventListener("keydown", (event) => {
	const buttons = [...selectionTools.querySelectorAll<HTMLButtonElement>("button")];
	const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
	if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && index >= 0) {
		event.preventDefault();
		buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length].focus();
	}
});

/* ------------------------------------------------- hover + click on marks */

let hoverFrame = 0;

function hideTooltip() {
	noteTooltip.hidden = true;
}

articleBody.addEventListener("pointermove", (event) => {
	if (event.pointerType !== "mouse" || hoverFrame || !notePopover.hidden) return;
	const { clientX, clientY, target } = event;
	hoverFrame = requestAnimationFrame(() => {
		hoverFrame = 0;
		if ((target as Element).closest(".note-marker")) return hideTooltip();
		const hit = noteAt(offsetAtPoint(clientX, clientY));
		if (!hit) return hideTooltip();

		noteTooltip.style.setProperty("--note-color", COLOR_VALUES[hit.note.color]);
		noteTooltip.replaceChildren();
		if (hit.note.note) {
			const text = document.createElement("span");
			text.className = "note-tooltip-text";
			text.textContent = hit.note.note;
			noteTooltip.append(text);
		}
		const hint = document.createElement("span");
		hint.className = "note-tooltip-hint";
		hint.textContent = hit.note.note ? "Click to edit" : "Click to add a note";
		noteTooltip.append(hint);
		noteTooltip.hidden = false;
		noteTooltip.style.left = `${Math.min(clientX + 12, innerWidth - noteTooltip.offsetWidth - 8)}px`;
		noteTooltip.style.top = `${Math.max(8, clientY - noteTooltip.offsetHeight - 10)}px`;
	});
});

articleBody.addEventListener("pointerleave", hideTooltip);

articleBody.addEventListener("click", (event) => {
	if ((event.target as Element).closest("a, button, input, textarea")) return;
	if (!window.getSelection()?.isCollapsed) return;
	const hit = noteAt(offsetAtPoint(event.clientX, event.clientY));
	if (!hit) return;
	const rect = new DOMRect(event.clientX - 1, event.clientY - 8, 2, 16);
	openEditor(hit.note, () => rect);
});

document.addEventListener("pointerdown", (event) => {
	const target = event.target as Element;
	if (!selectionTools.contains(target) && !articleBody.contains(target)) hideSelectionTools();
	if (!notePopover.hidden && !notePopover.contains(target) && !target.closest?.(".note-marker")) closeEditor();
});

/* ------------------------------------------------------- contents + toc */

function tocLink(heading: Heading) {
	const link = document.createElement("a");
	link.href = `#${heading.id}`;
	link.textContent = heading.title;
	link.dataset.headingId = heading.id;
	link.addEventListener("click", () => {
		if (!isDocked()) closePanels();
	});
	return link;
}

function buildTableOfContents() {
	const fragment = document.createDocumentFragment();
	let children: HTMLElement | null = null;

	for (const heading of headings) {
		if (heading.element.tagName === "H2") {
			const group = document.createElement("details");
			group.className = "toc-group";
			const summary = document.createElement("summary");
			const link = tocLink(heading);
			link.addEventListener("click", (event) => event.stopPropagation());
			summary.append(link);
			children = document.createElement("div");
			children.className = "toc-children";
			group.append(summary, children);
			fragment.append(group);
		} else if (children) {
			const link = tocLink(heading);
			link.classList.add(`toc-depth-${heading.element.tagName.slice(1)}`);
			children.append(link);
		}
	}

	toc.replaceChildren(fragment);
	toc.querySelectorAll<HTMLDetailsElement>("details.toc-group").forEach((group) => {
		if (group.querySelector(".toc-children")?.childElementCount) return;
		const link = group.querySelector("summary a");
		if (!link) return;
		const flat = document.createElement("div");
		flat.className = "toc-group";
		flat.append(link);
		group.replaceWith(flat);
	});
}

function observeHeadings() {
	let activeId = "";
	let openGroup: HTMLDetailsElement | null = null;
	const visible = new Map<string, IntersectionObserverEntry>();

	const activate = (id: string) => {
		if (!id || id === activeId) return;
		activeId = id;
		toc.querySelectorAll("a.active").forEach((link) => link.classList.remove("active"));
		const link = toc.querySelector<HTMLAnchorElement>(`a[data-heading-id="${CSS.escape(id)}"]`);
		link?.classList.add("active");
		const group = link?.closest<HTMLDetailsElement>("details") ?? null;
		if (group !== openGroup) {
			if (openGroup) openGroup.open = false;
			if (group) group.open = true;
			openGroup = group;
		}
		link?.scrollIntoView({ block: "nearest" });
	};

	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (entry.isIntersecting) visible.set(entry.target.id, entry);
				else visible.delete(entry.target.id);
			}
			const nearest = [...visible.values()].sort(
				(a, b) => Math.abs(a.boundingClientRect.top) - Math.abs(b.boundingClientRect.top),
			)[0];
			if (nearest) activate(nearest.target.id);
		},
		{ rootMargin: "-72px 0px -72% 0px", threshold: [0, 1] },
	);

	headings.forEach((heading) => observer.observe(heading.element));
	activate(headings[0]?.id ?? "");
}

function addCopyButtons() {
	articleBody.querySelectorAll<HTMLElement>("pre.th-code").forEach((pre) => {
		const code = pre.querySelector("code");
		if (!code) return;
		const block = document.createElement("div");
		block.className = "highlight";
		pre.before(block);
		block.append(pre);

		const button = document.createElement("button");
		button.type = "button";
		button.className = "copy-code-button";
		button.title = "Copy code";
		button.setAttribute("aria-label", "Copy code");
		button.innerHTML =
			'<svg class="copy-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"></path></svg>' +
			'<svg class="copied-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 4.5 4.5L19 7"></path></svg>';

		let copiedTimer = 0;
		button.addEventListener("click", async () => {
			try {
				await navigator.clipboard.writeText(code.textContent ?? "");
			} catch {
				showToast("Could not copy this example.");
				return;
			}
			button.classList.add("is-copied");
			button.setAttribute("aria-label", "Copied");
			button.title = "Copied";
			window.clearTimeout(copiedTimer);
			copiedTimer = window.setTimeout(() => {
				button.classList.remove("is-copied");
				button.setAttribute("aria-label", "Copy code");
				button.title = "Copy code";
			}, 1400);
		});
		block.append(button);
	});
}

/* ---------------------------------------------------------------- search */

type Section = {
	heading: Heading;
	level: number;
	crumb: string;
	body: string;
	/** Article offset of `body[0]`, so snippet positions map back to the page. */
	bodyStart: number;
};

/** Sections carry their ancestor titles so a result can say where it lives. */
function buildSections(): Section[] {
	const ancestors: string[] = [];
	return headings.map((heading, index) => {
		const level = Number(heading.element.tagName[1]);
		ancestors.length = level - 2;
		const crumb = ancestors.filter(Boolean).join(" › ");
		ancestors[level - 2] = heading.title;
		const end = headings[index + 1]?.start ?? articleText.length;
		const lastInHeading = lastIndexedTextWithin(heading.element);
		const bodyStart = lastInHeading ? (nodeStarts.get(lastInHeading) ?? heading.start) + lastInHeading.length : heading.start;
		return { heading, level, crumb, body: articleText.slice(bodyStart, end), bodyStart };
	});
}

let sections: Section[] = [];
let activeResult = -1;

function markMatch(parent: HTMLElement, text: string, query: string) {
	const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
	if (index === -1) {
		parent.textContent = text;
		return;
	}
	const mark = document.createElement("mark");
	mark.textContent = text.slice(index, index + query.length);
	parent.append(text.slice(0, index), mark, text.slice(index + query.length));
}

function highlightMatches(query: string) {
	const haystack = articleText.toLocaleLowerCase();
	const needle = query.toLocaleLowerCase();
	const ranges: Range[] = [];
	for (let at = haystack.indexOf(needle); at !== -1 && ranges.length < 250; at = haystack.indexOf(needle, at + needle.length)) {
		const range = rangeOf(at, at + query.length);
		if (range) ranges.push(range);
	}
	setHighlight("search-result", ranges);
	return ranges.length;
}

function setActiveResult(index: number) {
	const buttons = [...searchResults.querySelectorAll<HTMLButtonElement>(".search-result")];
	buttons.forEach((button) => {
		button.classList.remove("is-active");
		button.setAttribute("aria-selected", "false");
	});
	if (!buttons.length || index < 0) {
		activeResult = -1;
		searchInput.removeAttribute("aria-activedescendant");
		return;
	}
	activeResult = (index + buttons.length) % buttons.length;
	const active = buttons[activeResult];
	active.classList.add("is-active");
	active.setAttribute("aria-selected", "true");
	searchInput.setAttribute("aria-activedescendant", active.id);
	active.scrollIntoView({ block: "nearest" });
}

type Ranked = { section: Section; score: number; hits: number; at: number };

/** Title matches beat body matches; ties fall back to document order. */
function rank(query: string): Ranked[] {
	const ranked: Ranked[] = [];
	for (const section of sections) {
		const title = section.heading.title.toLocaleLowerCase();
		const body = section.body.toLocaleLowerCase();

		let score = 0;
		if (title === query) score = 120;
		else if (title.startsWith(query)) score = 90;
		else if (title.includes(query)) score = 70;
		else if (section.crumb.toLocaleLowerCase().includes(query)) score = 25;

		let hits = 0;
		let at = -1;
		for (let found = body.indexOf(query); found !== -1 && hits < 99; found = body.indexOf(query, found + query.length)) {
			if (at === -1) at = found;
			hits += 1;
		}
		if (!score && !hits) continue;

		score += Math.min(hits, 6) * 3 + (5 - section.level);
		ranked.push({ section, score, hits, at });
	}
	return ranked.sort((a, b) => b.score - a.score || a.section.heading.start - b.section.heading.start).slice(0, 40);
}

function resultRow(index: number, section: Section, query: string, hits: number, at: number) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "search-result";
	button.id = `search-result-${index}`;
	button.tabIndex = -1;
	button.setAttribute("role", "option");
	button.setAttribute("aria-selected", "false");

	const icon = document.createElement("span");
	icon.className = "search-result-icon";
	icon.setAttribute("aria-hidden", "true");
	icon.textContent = "#";

	const body = document.createElement("span");
	body.className = "search-result-body";
	if (section.crumb) {
		const crumb = document.createElement("span");
		crumb.className = "search-result-crumb";
		crumb.textContent = section.crumb;
		body.append(crumb);
	}
	const title = document.createElement("strong");
	markMatch(title, section.heading.title, query);
	body.append(title);

	if (query && at >= 0) {
		const from = Math.max(0, at - 44);
		const to = Math.min(section.body.length, at + query.length + 96);
		const snippet = document.createElement("span");
		snippet.className = "search-result-snippet";
		const text = section.body.slice(from, to).replace(/\s+/g, " ").trim();
		markMatch(snippet, `${from > 0 ? "…" : ""}${text}${to < section.body.length ? "…" : ""}`, query);
		body.append(snippet);
	}

	button.append(icon, body);
	if (hits > 1) {
		const count = document.createElement("span");
		count.className = "search-result-count";
		count.textContent = String(hits);
		count.title = `${hits} matches in this section`;
		button.append(count);
	}

	// `pointermove`, not `pointerenter`: a row appearing under a resting cursor
	// counts as an enter, which would steal the selection the moment we open.
	button.addEventListener("pointermove", () => {
		if (activeResult !== index) setActiveResult(index);
	});
	button.addEventListener("click", () => openResult(section, at >= 0 ? section.bodyStart + at : null, query.length));
	return button;
}

/** Jump to a section, landing on the matched phrase when there is one. */
function openResult(section: Section, offset: number | null, length: number) {
	commandPalette.close();
	// Settle the layout before aiming: a closing panel moves the target.
	if (!isDocked()) closePanels();

	const heading = section.heading.element;
	const range = offset === null ? null : rangeOf(offset, offset + length);
	flashHeading(heading);

	if (!range) {
		reveal(() => heading.getBoundingClientRect(), false);
		return;
	}
	setHighlight("active-note", [range]);
	window.clearTimeout(flashTimer);
	flashTimer = window.setTimeout(() => setHighlight("active-note", []), 1800);
	reveal(() => rectOfRange(range) ?? heading.getBoundingClientRect(), true);
}

function search(query: string) {
	const clean = query.trim();

	if (!clean) {
		// An empty palette is a section jumper rather than a dead end.
		setHighlight("search-result", []);
		searchGroupLabel.textContent = "Jump to a section";
		searchSummary.textContent = `${sections.length} sections`;
		const chapters = sections.filter(({ level }) => level === 2);
		searchResults.replaceChildren(...chapters.map((section, index) => resultRow(index, section, "", 0, -1)));
		setActiveResult(chapters.length ? 0 : -1);
		return;
	}

	const lower = clean.toLocaleLowerCase();
	const matches = rank(lower);
	const total = highlightMatches(clean);

	searchGroupLabel.textContent = matches.length ? "Sections" : "";
	searchSummary.textContent = `${total}${total >= 250 ? "+" : ""} match${total === 1 ? "" : "es"} in ${matches.length} section${matches.length === 1 ? "" : "s"}`;

	if (!matches.length) {
		const empty = document.createElement("p");
		empty.className = "search-empty";
		empty.textContent = `No section mentions “${clean}”.`;
		searchResults.replaceChildren(empty);
		setActiveResult(-1);
		return;
	}

	searchResults.replaceChildren(
		...matches.map(({ section, hits, at }, index) => resultRow(index, section, lower, hits, at)),
	);
	setActiveResult(0);
}

let searchTimer = 0;
searchInput.addEventListener("input", () => {
	window.clearTimeout(searchTimer);
	searchTimer = window.setTimeout(() => search(searchInput.value), 80);
});

function openSearch() {
	if (!notePopover.hidden) return;
	hideTooltip();
	if (!isDocked()) closePanels(false);
	if (!commandPalette.open) commandPalette.showModal();
	if (!searchResults.childElementCount) search("");
	setActiveResult(0);
	searchInput.select();
}

commandPalette.addEventListener("close", () => {
	searchInput.value = "";
	search("");
});
commandPalette.addEventListener("click", (event) => {
	if (event.target === commandPalette) commandPalette.close();
});
searchInput.addEventListener("keydown", (event) => {
	if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		event.preventDefault();
		setActiveResult(activeResult + (event.key === "ArrowDown" ? 1 : -1));
	} else if (event.key === "Enter" && activeResult >= 0) {
		event.preventDefault();
		searchResults.querySelectorAll<HTMLButtonElement>(".search-result")[activeResult]?.click();
	}
});
need("#open-search").addEventListener("click", openSearch);

/* ---------------------------------------------------------------- panels */

/** True when the notes panel sits beside the text instead of over it. */
function isDocked() {
	return matchMedia("(min-width: 1200px)").matches;
}

function openPanel(panel: "navigation" | "notes") {
	document.body.classList.toggle("navigation-open", panel === "navigation");
	document.body.classList.toggle("notes-open", panel === "notes");
	need("#open-navigation").setAttribute("aria-expanded", String(panel === "navigation"));
	need("#toggle-notes").setAttribute("aria-expanded", String(panel === "notes"));
	scrim.hidden = panel === "notes" && isDocked();
	if (panel === "notes" && isDocked()) store(DOCK_KEY, "true");
	if (!isDocked() || panel === "navigation") {
		requestAnimationFrame(() => (panel === "notes" ? notesSidebar : readerSidebar).focus());
	}
}

function closePanels(restoreFocus = true) {
	const wasOpen = document.body.classList.contains("navigation-open") || document.body.classList.contains("notes-open");
	document.body.classList.remove("navigation-open", "notes-open");
	need("#open-navigation").setAttribute("aria-expanded", "false");
	need("#toggle-notes").setAttribute("aria-expanded", "false");
	scrim.hidden = true;
	if (isDocked()) store(DOCK_KEY, "false");
	if (wasOpen && restoreFocus) readerDocument.focus({ preventScroll: true });
}

function togglePanel(panel: "navigation" | "notes") {
	if (document.body.classList.contains(`${panel}-open`)) closePanels();
	else openPanel(panel);
}

need("#open-navigation").addEventListener("click", () => togglePanel("navigation"));
need("#toggle-notes").addEventListener("click", () => togglePanel("notes"));
document.querySelectorAll("[data-close-panels]").forEach((button) => button.addEventListener("click", () => closePanels()));
scrim.addEventListener("click", () => closePanels());

function toggleTheme() {
	const dark = !document.body.classList.contains("dark-mode");
	document.body.classList.toggle("dark-mode", dark);
	document.documentElement.classList.toggle("dark-mode", dark);
	store("theme", dark ? "dark" : "light");
}

need("#theme-toggle").addEventListener("click", toggleTheme);

/* ------------------------------------------------------------- shortcuts */

function trapFocus(container: HTMLElement, event: KeyboardEvent) {
	const focusable = [...container.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), textarea, select, summary')]
		.filter((element) => !element.hasAttribute("disabled") && element.offsetParent !== null);
	const first = focusable[0];
	const last = focusable.at(-1);
	if (!first || !last) return;
	const active = document.activeElement;
	if (!container.contains(active) || active === container || (event.shiftKey ? active === first : active === last)) {
		event.preventDefault();
		(event.shiftKey ? last : first).focus();
	}
}

document.addEventListener("keydown", (event) => {
	const target = event.target as HTMLElement;
	const typing = /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable;

	if (event.key === "Tab" && !isDocked()) {
		if (document.body.classList.contains("navigation-open")) return trapFocus(readerSidebar, event);
		if (document.body.classList.contains("notes-open")) return trapFocus(notesSidebar, event);
		return;
	}

	if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
		event.preventDefault();
		openSearch();
		return;
	}

	if (event.key === "/" && !typing) {
		event.preventDefault();
		openSearch();
		return;
	}

	if (event.key === "Escape") {
		hideTooltip();
		hideSelectionTools();
		if (!notePopover.hidden) closeEditor();
		else if (commandPalette.open) commandPalette.close();
		else if (!isDocked()) closePanels();
		return;
	}

	// Alt rewrites event.key on macOS, so the physical key is the reliable signal.
	if (!event.altKey || event.metaKey || event.ctrlKey) return;
	const key = { KeyC: "c", KeyN: "n", KeyT: "t", KeyH: "h", KeyM: "m" }[event.code];

	if (key === "c" || key === "n" || key === "t") {
		event.preventDefault();
		if (key === "c") togglePanel("navigation");
		else if (key === "n") togglePanel("notes");
		else toggleTheme();
	} else if ((key === "h" || key === "m") && !typing) {
		const selection = liveSelection();
		const rect = armedRect;
		if (!selection) return;
		event.preventDefault();
		if (key === "h") {
			addNote(selection, "", preferredColor);
			clearSelection();
			showToast("Highlight saved.");
		} else if (rect) {
			openEditor(selection, () => rect);
		}
	}
});

/* ------------------------------------------------------- import / export */

notesSearch.addEventListener("input", render);
notesSort.addEventListener("change", render);
notesControls.querySelectorAll<HTMLButtonElement>("[data-notes-filter]").forEach((button) => {
	button.addEventListener("click", () => {
		filter = button.dataset.notesFilter as NotesFilter;
		notesControls.querySelectorAll("[data-notes-filter]").forEach((item) => {
			item.setAttribute("aria-pressed", String(item === button));
		});
		render();
	});
});

function notesAsMarkdown() {
	const ordered = [...notes].sort((a, b) => a.start - b.start);
	const lines = ["# Learn Odin — my notes", ""];
	let section = "";
	for (const note of ordered) {
		if (note.section !== section) {
			section = note.section;
			lines.push(`## ${section}`, "");
		}
		lines.push(`> ${note.quote.replace(/\n/g, "\n> ")}`, "");
		if (note.note) lines.push(note.note, "");
	}
	return lines.join("\n");
}

need("#copy-notes").addEventListener("click", async () => {
	if (!notes.length) return showToast("There is nothing to copy yet.");
	try {
		await navigator.clipboard.writeText(notesAsMarkdown());
		showToast("Notes copied as Markdown.");
	} catch {
		showToast("Could not copy the notes.");
	}
});

need("#export-notes").addEventListener("click", () => {
	const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), notes }, null, 2);
	const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `learn-odin-notes-${new Date().toISOString().slice(0, 10)}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 0);
	showToast(`${notes.length} annotation${notes.length === 1 ? "" : "s"} exported.`);
});

need("#import-notes-button").addEventListener("click", () => importInput.click());

importInput.addEventListener("change", async () => {
	const file = importInput.files?.[0];
	importInput.value = "";
	if (!file) return;
	try {
		const parsed = JSON.parse(await file.text()) as unknown;
		const source = parsed && typeof parsed === "object" && "notes" in parsed ? (parsed as { notes: unknown }).notes : parsed;
		const known = new Set(notes.map(({ id }) => id));
		const additions = normalizeNotes(source).filter((note) => !known.has(note.id) && known.add(note.id));
		if (!additions.length) {
			showToast("No new annotations in that file.");
			return;
		}
		notes = [...additions, ...notes];
		save();
		showToast(`${additions.length} annotation${additions.length === 1 ? "" : "s"} imported.`);
	} catch {
		showToast("That notes file could not be read.");
	}
});

/* ----------------------------------------------------------------- chrome */

function showToast(message: string, options?: { label: string; action: () => void; duration?: number }) {
	window.clearTimeout(toastTimer);
	toastMessage.textContent = message;
	toastAction.hidden = !options;
	toastAction.textContent = options?.label ?? "";
	toastAction.onclick = options
		? () => {
			window.clearTimeout(toastTimer);
			toast.hidden = true;
			options.action();
		}
		: null;
	toast.hidden = false;
	toastTimer = window.setTimeout(() => (toast.hidden = true), options?.duration ?? 2400);
}

function updateProgress() {
	const max = document.documentElement.scrollHeight - innerHeight;
	progressBar.style.width = `${max > 0 ? Math.min(100, Math.max(0, (scrollY / max) * 100)) : 0}%`;
}

let chromeFrame = 0;
function refreshChrome() {
	if (chromeFrame) return;
	chromeFrame = requestAnimationFrame(() => {
		chromeFrame = 0;
		updateProgress();
		hideTooltip();
		if (!notePopover.hidden) place(notePopover, anchorRect?.() ?? null);
		if (!selectionTools.hidden) {
		const selection = window.getSelection();
		place(selectionTools, selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : armedRect);
	}
	});
}

addEventListener("scroll", refreshChrome, { passive: true });
addEventListener("resize", () => {
	refreshChrome();
	if (!isDocked() && document.body.classList.contains("notes-open")) scrim.hidden = false;
	if (isDocked()) scrim.hidden = true;
});

/* -------------------------------------------------------------- start up */

prepareOfficialLinks();
buildTextIndex();
buildHeadingIndex();
buildTableOfContents();
addCopyButtons();
observeHeadings();
sections = buildSections();
render();
updateProgress();

// The inline head script opens the docked panel early to avoid a flash; confirm it here.
document.body.classList.remove("notes-open");
if (isDocked() && read(DOCK_KEY) === "true") openPanel("notes");

if (!highlightRegistry || !HighlightCtor) {
	showToast("This browser cannot paint highlights, but your notes are still saved.");
}
