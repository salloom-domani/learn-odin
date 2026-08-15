type NoteColor = "yellow" | "blue" | "green";

type SavedNote = {
	id: string;
	start: number;
	end: number;
	quote: string;
	prefix: string;
	suffix: string;
	section: string;
	color: NoteColor;
	note: string;
	createdAt: number;
};

type TextEntry = {
	node: Text;
	start: number;
	end: number;
};

type PendingSelection = {
	start: number;
	end: number;
	quote: string;
	prefix: string;
	suffix: string;
	section: string;
};

type SearchSection = {
	heading: HTMLHeadingElement;
	title: string;
	text: string;
};

type NotesFilter = "all" | "notes" | "highlights";
type NotesSort = "newest" | "oldest" | "document";

const foundArticle = document.querySelector<HTMLElement>(".reader-document article");
const foundArticleBody = foundArticle?.querySelector<HTMLElement>(".odin-article");

if (!foundArticle || !foundArticleBody) {
	throw new Error("The Odin article is missing.");
}

const article: HTMLElement = foundArticle;
const articleBody: HTMLElement = foundArticleBody;

const commandPalette = document.querySelector<HTMLDialogElement>("#command-palette")!;
const searchInput = document.querySelector<HTMLInputElement>("#command-search")!;
const searchSummary = document.querySelector<HTMLElement>("#search-summary")!;
const searchResults = document.querySelector<HTMLElement>("#search-results")!;
const toc = document.querySelector<HTMLElement>("#overview-toc")!;
const selectionTools = document.querySelector<HTMLElement>("#selection-tools")!;
const noteHoverPreview = document.querySelector<HTMLElement>("#note-hover-preview")!;
const noteComposer = document.querySelector<HTMLElement>("#note-composer")!;
const noteForm = document.querySelector<HTMLFormElement>("#note-form")!;
const noteText = document.querySelector<HTMLTextAreaElement>("#note-text")!;
const selectedQuote = document.querySelector<HTMLElement>("#selected-quote")!;
const readerSidebar = document.querySelector<HTMLElement>("#reader-sidebar")!;
const readerDocument = document.querySelector<HTMLElement>("#reader-document")!;
const notesSidebar = document.querySelector<HTMLElement>("#notes-sidebar")!;
const notesList = document.querySelector<HTMLElement>("#notes-list")!;
const notesEmpty = document.querySelector<HTMLElement>("#notes-empty")!;
const notesEmptyTitle = document.querySelector<HTMLElement>("#notes-empty-title")!;
const notesEmptyDetail = document.querySelector<HTMLElement>("#notes-empty-detail")!;
const noteCount = document.querySelector<HTMLElement>("#note-count")!;
const mobileNoteCount = document.querySelector<HTMLElement>("#mobile-note-count")!;
const notesControls = document.querySelector<HTMLElement>("#notes-controls")!;
const notesSearch = document.querySelector<HTMLInputElement>("#notes-search")!;
const notesSort = document.querySelector<HTMLSelectElement>("#notes-sort")!;
const notesResultsSummary = document.querySelector<HTMLElement>("#notes-results-summary")!;
const importNotesButton = document.querySelector<HTMLButtonElement>("#import-notes-button")!;
const importNotesInput = document.querySelector<HTMLInputElement>("#import-notes")!;
const progressBar = document.querySelector<HTMLElement>("#reading-progress-bar")!;
const toast = document.querySelector<HTMLElement>("#reader-toast")!;
const toastMessage = document.querySelector<HTMLElement>("#toast-message")!;
const toastAction = document.querySelector<HTMLButtonElement>("#toast-action")!;
const scrim = document.querySelector<HTMLElement>("#reader-scrim")!;

const STORAGE_KEY = "learn-odin:overview-notes:v1";
const COLOR_KEY = "learn-odin:note-color:v1";
const officialOrigin = "https://odin-lang.org";
const highlightRegistry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
const HighlightConstructor = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
const highlightsSupported = Boolean(highlightRegistry && HighlightConstructor);

const annotationColors: Record<NoteColor, string> = {
	yellow: "#f3cd5e",
	blue: "#73b7e8",
	green: "#6fcb9f",
};

let textEntries: TextEntry[] = [];
let articleText = "";
let pendingSelection: PendingSelection | null = null;
let selectionRect: DOMRect | null = null;
let notes = loadNotes();
let preferredNoteColor = loadPreferredColor();
let toastTimer = 0;
let activeNoteTimer = 0;
let lastPanelTrigger: HTMLElement | null = null;
let lastComposerTrigger: HTMLElement | null = null;
let lastInlineEditorFocus: HTMLElement | null = null;
let activeNotesFilter: NotesFilter = "all";

prepareOfficialLinks();
buildTextIndex();
const searchSections = buildSearchSections();
buildTableOfContents();
addCopyButtons();
renderNotes();
observeHeadings();
updateProgress();

if (!highlightsSupported) {
	const instruction = document.querySelector<HTMLElement>(".notes-instruction");
	if (instruction) instruction.textContent = "Notes are supported; visible text highlighting is unavailable in this browser.";
	const highlightButton = selectionTools.querySelector<HTMLButtonElement>('[data-selection-action="highlight"]');
	if (highlightButton) {
		highlightButton.disabled = true;
		highlightButton.title = "Text highlighting is unavailable in this browser";
	}
}

function prepareOfficialLinks() {
	article.querySelectorAll<HTMLAnchorElement>('a[href^="/"]').forEach((link) => {
		link.href = `${officialOrigin}${link.getAttribute("href")}`;
	});

	article.querySelectorAll<HTMLImageElement>('img[src^="/"]').forEach((image) => {
		image.src = `${officialOrigin}${image.getAttribute("src")}`;
	});
}

function buildTextIndex() {
	textEntries = [];
	articleText = "";
	const walker = document.createTreeWalker(articleBody, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode() as Text | null;

	while (node) {
		const start = articleText.length;
		articleText += node.data;
		textEntries.push({ node, start, end: articleText.length });
		node = walker.nextNode() as Text | null;
	}
}

function headingText(heading: Element) {
	const copy = heading.cloneNode(true) as HTMLElement;
	copy.querySelectorAll('a.text-decoration-none[href^="#"]').forEach((anchor) => anchor.remove());
	return copy.textContent?.trim() ?? "";
}

function buildSearchSections(): SearchSection[] {
	const headings = [...articleBody.querySelectorAll<HTMLHeadingElement>("h2, h3, h4, h5")];
	return headings.map((heading, index) => {
		const next = headings[index + 1];
		const range = document.createRange();
		range.setStartBefore(heading);
		if (next) range.setEndBefore(next);
		else range.setEndAfter(articleBody.lastChild ?? heading);
		return {
			heading,
			title: headingText(heading),
			text: range.toString().replace(/\s+/g, " ").trim(),
		};
	});
}

function buildTableOfContents() {
	const fragment = document.createDocumentFragment();
	const headings = [...articleBody.querySelectorAll<HTMLHeadingElement>("h2, h3, h4, h5")];
	let currentChildren: HTMLElement | null = null;

	for (const heading of headings) {
		const title = headingText(heading);
		if (heading.tagName === "H2") {
			const details = document.createElement("details");
			details.className = "toc-group";

			const summary = document.createElement("summary");
			const link = tocLink(heading, title);
			link.addEventListener("click", (event) => event.stopPropagation());
			summary.append(link);

			currentChildren = document.createElement("div");
			currentChildren.className = "toc-children";
			details.append(summary, currentChildren);
			fragment.append(details);
		} else if (currentChildren) {
			const link = tocLink(heading, title);
			link.classList.add(`toc-depth-${heading.tagName.slice(1)}`);
			currentChildren.append(link);
		}
	}

	toc.replaceChildren(fragment);
	toc.querySelectorAll<HTMLDetailsElement>("details.toc-group").forEach((details) => {
		const children = details.querySelector<HTMLElement>(".toc-children");
		if (children?.childElementCount) return;
		const link = details.querySelector<HTMLAnchorElement>("summary a");
		if (!link) return;
		const single = document.createElement("div");
		single.className = "toc-group toc-single";
		single.append(link);
		details.replaceWith(single);
	});
}

function tocLink(heading: HTMLHeadingElement, title: string) {
	const link = document.createElement("a");
	link.href = `#${heading.id}`;
	link.textContent = title;
	link.dataset.headingId = heading.id;
	link.addEventListener("click", () => {
		closePanels();
	});
	return link;
}

function observeHeadings() {
	const headings = [...articleBody.querySelectorAll<HTMLHeadingElement>("h2, h3, h4, h5")];
	let activeId = headings[0]?.id;
	let autoOpenedGroup: HTMLDetailsElement | null = null;
	const visible = new Map<string, IntersectionObserverEntry>();

	const activate = (id: string) => {
		if (!id || id === activeId) return;
		activeId = id;
		toc.querySelectorAll("a.active").forEach((link) => link.classList.remove("active"));
		const link = toc.querySelector<HTMLAnchorElement>(`a[data-heading-id="${CSS.escape(id)}"]`);
		link?.classList.add("active");
		const group = link?.closest<HTMLDetailsElement>("details") ?? null;
		if (group !== autoOpenedGroup) {
			if (autoOpenedGroup) autoOpenedGroup.open = false;
			if (group) group.open = true;
			autoOpenedGroup = group;
		}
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

	headings.forEach((heading) => observer.observe(heading));
	if (activeId) {
		activeId = "";
		activate(headings[0]?.id ?? "");
	}
}

function addCopyButtons() {
	articleBody.querySelectorAll<HTMLElement>("pre.th-code").forEach((pre) => {
		const code = pre.querySelector<HTMLElement>("code");
		if (!code) return;

		const block = document.createElement("div");
		block.className = "highlight";
		pre.before(block);
		block.append(pre);

		const button = document.createElement("button");
		button.className = "copy-code-button";
		button.type = "button";
		button.title = "Copy code";
		button.setAttribute("aria-label", "Copy code");
		button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"></path></svg><span>Copy</span>';
		button.addEventListener("click", async () => {
			try {
				await navigator.clipboard.writeText(code.textContent ?? "");
				const label = button.querySelector("span")!;
				label.textContent = "Copied";
				button.title = "Copied";
				setTimeout(() => {
					label.textContent = "Copy";
					button.title = "Copy code";
				}, 1400);
			} catch {
				showToast("Could not copy this example.");
			}
		});
		block.append(button);
	});
}

function locateOffset(offset: number, preferEnd = false) {
	const bounded = Math.max(0, Math.min(offset, articleText.length));
	const entry = textEntries.find(({ start, end }) =>
		preferEnd ? bounded > start && bounded <= end : bounded >= start && bounded < end,
	) ?? textEntries.at(-1);
	if (!entry) return null;
	return { node: entry.node, offset: Math.max(0, Math.min(bounded - entry.start, entry.node.length)) };
}

function rangeFromOffsets(start: number, end: number) {
	const from = locateOffset(start);
	const to = locateOffset(end, true);
	if (!from || !to || end <= start) return null;
	const range = document.createRange();
	try {
		range.setStart(from.node, from.offset);
		range.setEnd(to.node, to.offset);
		return range;
	} catch {
		return null;
	}
}

function indexedBoundaryOffset(container: Node, offset: number) {
	if (container.nodeType === Node.TEXT_NODE) {
		const entry = textEntries.find(({ node }) => node === container);
		if (entry) return entry.start + Math.max(0, Math.min(offset, entry.node.length));
	}

	const boundary = document.createRange();
	try {
		boundary.setStart(container, offset);
		boundary.collapse(true);
	} catch {
		return null;
	}

	for (const entry of textEntries) {
		if (boundary.comparePoint(entry.node, 0) >= 0) return entry.start;
	}
	return articleText.length;
}

function offsetsFromRange(range: Range) {
	if (!articleBody.contains(range.startContainer) || !articleBody.contains(range.endContainer)) return null;
	let start = indexedBoundaryOffset(range.startContainer, range.startOffset);
	let end = indexedBoundaryOffset(range.endContainer, range.endOffset);
	if (start === null || end === null || end <= start) return null;

	let quote = articleText.slice(start, end);
	const leading = quote.match(/^\s*/)?.[0].length ?? 0;
	const trailing = quote.match(/\s*$/)?.[0].length ?? 0;
	start += leading;
	end -= trailing;
	quote = articleText.slice(start, end);
	if (!quote) return null;
	return { start, end, quote };
}

function sectionAtOffset(offset: number) {
	const point = locateOffset(offset);
	let element = point?.node.parentElement ?? null;
	while (element && element !== articleBody) {
		let sibling: Element | null = element;
		while (sibling) {
			if (/^H[2-4]$/.test(sibling.tagName)) return headingText(sibling);
			sibling = sibling.previousElementSibling;
		}
		element = element.parentElement;
	}
	return "Introduction";
}

function selectionAnchor(selection: { start: number; end: number; quote: string }): PendingSelection {
	return {
		...selection,
		prefix: articleText.slice(Math.max(0, selection.start - 40), selection.start),
		suffix: articleText.slice(selection.end, selection.end + 40),
		section: sectionAtOffset(selection.start),
	};
}

function resolveNote(note: SavedNote) {
	if (articleText.slice(note.start, note.end) === note.quote) {
		return { start: note.start, end: note.end };
	}

	let cursor = 0;
	let best: { start: number; end: number; score: number } | null = null;
	while (cursor < articleText.length) {
		const start = articleText.indexOf(note.quote, cursor);
		if (start === -1) break;
		const end = start + note.quote.length;
		let score = 0;
		if (articleText.slice(Math.max(0, start - note.prefix.length), start) === note.prefix) score += 2;
		if (articleText.slice(end, end + note.suffix.length) === note.suffix) score += 2;
		score -= Math.min(Math.abs(start - note.start) / Math.max(articleText.length, 1), 1);
		if (!best || score > best.score) best = { start, end, score };
		cursor = start + Math.max(note.quote.length, 1);
	}
	return best ? { start: best.start, end: best.end } : null;
}

function setHighlight(name: string, ranges: Range[]) {
	if (!highlightRegistry || !HighlightConstructor) return;
	if (ranges.length) highlightRegistry.set(name, new HighlightConstructor(...ranges));
	else highlightRegistry.delete(name);
}

function renderNoteHighlights() {
	const colors: Record<NoteColor, Range[]> = { yellow: [], blue: [], green: [] };
	for (const note of notes) {
		const location = resolveNote(note);
		if (!location) continue;
		const range = rangeFromOffsets(location.start, location.end);
		if (range) colors[note.color].push(range);
	}
	(Object.keys(colors) as NoteColor[]).forEach((color) => setHighlight(`note-${color}`, colors[color]));
}

function normalizeNote(value: unknown): SavedNote | null {
	if (!value || typeof value !== "object") return null;
	const note = value as Record<string, unknown>;
	const color = note.color;
	if (
		typeof note.id !== "string" ||
		!note.id ||
		typeof note.quote !== "string" ||
		!note.quote ||
		typeof note.start !== "number" ||
		!Number.isFinite(note.start) ||
		typeof note.end !== "number" ||
		!Number.isFinite(note.end) ||
		note.end <= note.start ||
		!(["yellow", "blue", "green"] as unknown[]).includes(color)
	) return null;

	return {
		id: note.id,
		start: note.start,
		end: note.end,
		quote: note.quote,
		prefix: typeof note.prefix === "string" ? note.prefix : "",
		suffix: typeof note.suffix === "string" ? note.suffix : "",
		section: typeof note.section === "string" && note.section ? note.section : "Introduction",
		color: color as NoteColor,
		note: typeof note.note === "string" ? note.note : "",
		createdAt: typeof note.createdAt === "number" && Number.isFinite(note.createdAt) ? note.createdAt : Date.now(),
	};
}

function normalizeNotes(value: unknown): SavedNote[] {
	if (!Array.isArray(value)) return [];
	return value.map(normalizeNote).filter((note): note is SavedNote => Boolean(note));
}

function loadNotes(): SavedNote[] {
	try {
		return normalizeNotes(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"));
	} catch {
		return [];
	}
}

function loadPreferredColor(): NoteColor {
	try {
		const color = localStorage.getItem(COLOR_KEY);
		if (color === "blue" || color === "green") return color;
	} catch {}
	return "yellow";
}

function savePreferredColor(color: NoteColor) {
	preferredNoteColor = color;
	try {
		localStorage.setItem(COLOR_KEY, color);
	} catch {}
}

function saveNotes() {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
	} catch {
		showToast("Notes could not be saved in this browser.");
	}
}

function addNote(selection: PendingSelection, note: string, color: NoteColor) {
	notes.unshift({
		id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
		...selection,
		note: note.trim(),
		color,
		createdAt: Date.now(),
	});
	savePreferredColor(color);
	saveNotes();
	renderNotes();
	window.getSelection()?.removeAllRanges();
	selectionTools.hidden = true;
	showToast(note.trim() ? "Note saved." : "Highlight saved.");
}

function beginEditingNote(note: SavedNote, card: HTMLElement) {
	const form = document.createElement("form");
	form.className = "note-editor";
	const textarea = document.createElement("textarea");
	textarea.value = note.note;
	textarea.placeholder = "Add a thought, question, or takeaway…";
	textarea.setAttribute("aria-label", `Edit annotation in ${note.section}`);
	textarea.setAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");

	let selectedColor = note.color;
	const colorPicker = document.createElement("div");
	colorPicker.className = "note-editor-colors";
	colorPicker.setAttribute("role", "group");
	colorPicker.setAttribute("aria-label", "Highlight color");
	for (const color of Object.keys(annotationColors) as NoteColor[]) {
		const button = document.createElement("button");
		button.type = "button";
		button.title = `${color[0].toUpperCase()}${color.slice(1)}`;
		button.setAttribute("aria-label", `Use ${color} highlight`);
		button.setAttribute("aria-pressed", String(color === selectedColor));
		const dot = document.createElement("span");
		dot.className = `color-dot ${color}`;
		button.append(dot);
		button.addEventListener("click", () => {
			selectedColor = color;
			card.style.setProperty("--note-color", annotationColors[color]);
			colorPicker.querySelectorAll("button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
		});
		colorPicker.append(button);
	}

	const actions = document.createElement("div");
	actions.className = "note-editor-actions";
	const cancel = document.createElement("button");
	cancel.type = "button";
	cancel.textContent = "Cancel";
	const save = document.createElement("button");
	save.type = "submit";
	save.className = "save-edit";
	save.textContent = "Save";
	actions.append(cancel, save);
	const editorFooter = document.createElement("div");
	editorFooter.className = "note-editor-footer";
	editorFooter.append(colorPicker, actions);
	form.append(textarea, editorFooter);
	card.replaceChildren(form);
	textarea.focus();
	textarea.select();

	cancel.addEventListener("click", () => {
		renderNotes();
		requestAnimationFrame(() => notesList.querySelector<HTMLButtonElement>(`[data-note-id="${CSS.escape(note.id)}"] .note-card-jump`)?.focus());
	});
	textarea.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			form.requestSubmit();
		}
	});
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		note.note = textarea.value.trim();
		note.color = selectedColor;
		savePreferredColor(selectedColor);
		saveNotes();
		renderNotes();
		showToast(note.note ? "Note updated." : "Converted to a highlight.");
	});
}

function deleteNote(note: SavedNote) {
	const index = notes.findIndex(({ id }) => id === note.id);
	if (index < 0) return;
	const [removed] = notes.splice(index, 1);
	saveNotes();
	renderNotes();
	showToast("Annotation deleted.", {
		label: "Undo",
		action: () => {
			if (notes.some(({ id }) => id === removed.id)) return;
			notes.splice(Math.min(index, notes.length), 0, removed);
			saveNotes();
			renderNotes();
			showToast("Annotation restored.");
		},
		duration: 5000,
	});
}

function formatNoteDate(timestamp: number) {
	const date = new Date(timestamp);
	const today = new Date();
	const sameYear = date.getFullYear() === today.getFullYear();
	return new Intl.DateTimeFormat(undefined, {
		month: "short",
		day: "numeric",
		...(sameYear ? {} : { year: "numeric" as const }),
	}).format(date);
}

function filteredAndSortedNotes() {
	const query = notesSearch.value.trim().toLocaleLowerCase();
	const filtered = notes.filter((note) => {
		if (activeNotesFilter === "notes" && !note.note) return false;
		if (activeNotesFilter === "highlights" && note.note) return false;
		if (!query) return true;
		return `${note.section}\n${note.quote}\n${note.note}`.toLocaleLowerCase().includes(query);
	});
	const sort = notesSort.value as NotesSort;
	return [...filtered].sort((a, b) => {
		if (sort === "oldest") return a.createdAt - b.createdAt;
		if (sort === "document") return (resolveNote(a)?.start ?? a.start) - (resolveNote(b)?.start ?? b.start);
		return b.createdAt - a.createdAt;
	});
}

function renderNotes() {
	const visibleNotes = filteredAndSortedNotes();
	const fragment = document.createDocumentFragment();

	for (const note of visibleNotes) {
		const location = resolveNote(note);
		const card = document.createElement("article");
		card.className = `note-card ${note.note ? "has-note" : "is-highlight"}${location ? "" : " is-orphaned"}`;
		card.dataset.noteId = note.id;
		card.style.setProperty("--note-color", annotationColors[note.color]);

		const jump = document.createElement("button");
		jump.className = "note-card-jump";
		jump.type = "button";
		jump.setAttribute("aria-label", location ? `Go to annotation in ${note.section}` : `Annotation in ${note.section} is no longer attached`);
		jump.title = location ? "Go to highlighted passage" : "This passage could not be found in the current guide";
		const meta = document.createElement("span");
		meta.className = "note-card-meta";
		const section = document.createElement("span");
		section.className = "note-card-section";
		section.textContent = note.section;
		const date = document.createElement("time");
		date.className = "note-card-date";
		date.dateTime = new Date(note.createdAt).toISOString();
		date.textContent = formatNoteDate(note.createdAt);
		meta.append(section, date);
		const quote = document.createElement("span");
		quote.className = "note-card-quote";
		quote.textContent = `“${note.quote}”`;
		jump.append(meta, quote);
		if (note.note) {
			const text = document.createElement("span");
			text.className = "note-card-text";
			text.textContent = note.note;
			jump.append(text);
		}
		if (!location) {
			const warning = document.createElement("span");
			warning.className = "note-card-warning";
			warning.textContent = "Passage no longer found";
			jump.append(warning);
		}
		jump.addEventListener("click", () => focusNote(note));

		const actions = document.createElement("div");
		actions.className = "note-card-actions";
		const edit = document.createElement("button");
		edit.type = "button";
		edit.textContent = note.note ? "Edit note" : "Add note";
		edit.addEventListener("click", () => beginEditingNote(note, card));
		const remove = document.createElement("button");
		remove.className = "delete-note";
		remove.type = "button";
		remove.textContent = "Delete";
		remove.addEventListener("click", () => deleteNote(note));
		actions.append(edit, remove);
		card.append(jump, actions);
		fragment.append(card);
	}

	notesList.replaceChildren(fragment);
	const hasFilters = Boolean(notesSearch.value.trim()) || activeNotesFilter !== "all";
	notesEmpty.hidden = visibleNotes.length > 0;
	notesEmptyTitle.textContent = notes.length && hasFilters ? "No matching annotations" : "No annotations yet";
	notesEmptyDetail.textContent = notes.length && hasFilters ? "Try another search or filter." : "Select text in the article to highlight it or add a note.";
	notesControls.hidden = notes.length === 0;
	notesResultsSummary.textContent = hasFilters || visibleNotes.length !== notes.length
		? `${visibleNotes.length} of ${notes.length} annotation${notes.length === 1 ? "" : "s"}`
		: "";
	noteCount.textContent = String(notes.length);
	mobileNoteCount.textContent = String(notes.length);
	mobileNoteCount.hidden = notes.length === 0;
	renderNoteHighlights();
	renderNoteMarkers();
}

notesSearch.addEventListener("input", renderNotes);
notesSort.addEventListener("change", renderNotes);
notesControls.querySelectorAll<HTMLButtonElement>("[data-notes-filter]").forEach((button) => {
	button.addEventListener("click", () => {
		activeNotesFilter = button.dataset.notesFilter as NotesFilter;
		notesControls.querySelectorAll<HTMLButtonElement>("[data-notes-filter]").forEach((item) => {
			item.setAttribute("aria-pressed", String(item === button));
		});
		renderNotes();
	});
});

function renderNoteMarkers() {
	noteHoverPreview.hidden = true;
	articleBody.querySelectorAll(".note-marker").forEach((marker) => marker.remove());
	articleBody.querySelectorAll(".note-anchor-host").forEach((host) => host.classList.remove("note-anchor-host"));
	const markerCounts = new Map<HTMLElement, number>();

	for (const note of notes.filter(({ note }) => Boolean(note.trim()))) {
		const location = resolveNote(note);
		if (!location) continue;
		const range = rangeFromOffsets(location.start, location.end);
		const start = range?.startContainer.parentElement;
		if (!range || !start) continue;
		const host = start.closest<HTMLElement>(".highlight, p, li, blockquote, h2, h3, h4, h5, td, th") ?? start;
		host.classList.add("note-anchor-host");
		const markerIndex = markerCounts.get(host) ?? 0;
		markerCounts.set(host, markerIndex + 1);

		const marker = document.createElement("button");
		marker.className = "note-marker";
		marker.type = "button";
		marker.dataset.noteId = note.id;
		marker.setAttribute("aria-label", `Open note in ${note.section}: ${note.note}`);
		marker.setAttribute("aria-keyshortcuts", "Shift+F10");
		marker.title = "Open note; press Shift+F10 to edit";
		marker.style.setProperty("--note-color", annotationColors[note.color]);
		marker.style.setProperty("--marker-index", String(markerIndex));
		marker.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l3 3v15H6z"></path><path d="M9 10h6M9 14h6"></path></svg>';
		marker.addEventListener("click", () => {
			openPanel("notes");
			focusNote(note, false);
			requestAnimationFrame(() => notesList.querySelector<HTMLButtonElement>(`[data-note-id="${CSS.escape(note.id)}"] .note-card-jump`)?.focus());
		});
		const editFromMarker = (event: Event) => {
			event.preventDefault();
			const rect = marker.getBoundingClientRect();
			openInlineNoteEditor(note, rect.left, rect.bottom);
		};
		marker.addEventListener("contextmenu", editFromMarker);
		marker.addEventListener("keydown", (event) => {
			if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) editFromMarker(event);
		});
		host.append(marker);
	}
}

function articleOffsetFromPoint(x: number, y: number) {
	const pointDocument = document as unknown as {
		caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
		caretRangeFromPoint?: (x: number, y: number) => Range | null;
	};
	const position = pointDocument.caretPositionFromPoint?.(x, y);
	if (position && articleBody.contains(position.offsetNode)) {
		return indexedBoundaryOffset(position.offsetNode, position.offset);
	}
	const range = pointDocument.caretRangeFromPoint?.(x, y);
	if (range && articleBody.contains(range.startContainer)) {
		return indexedBoundaryOffset(range.startContainer, range.startOffset);
	}
	return null;
}

let noteHoverFrame = 0;
let noteHoverTimer = 0;
let noteHoverX = 0;
let noteHoverY = 0;

function noteAtOffset(offset: number | null) {
	if (offset === null) return null;
	return notes.find((note) => {
		const location = resolveNote(note);
		return Boolean(location && offset >= location.start && offset < location.end);
	}) ?? null;
}

function positionNoteHoverPreview(x: number, y: number) {
	const width = noteHoverPreview.offsetWidth;
	const height = noteHoverPreview.offsetHeight;
	const left = x + width + 14 <= innerWidth ? x + 12 : x - width - 12;
	const top = y - height - 6 >= 8
		? y - height - 6
		: Math.min(innerHeight - height - 8, y + 10);
	noteHoverPreview.style.left = `${Math.max(8, left)}px`;
	noteHoverPreview.style.top = `${Math.max(8, top)}px`;
}

function hideNoteHoverPreview() {
	const wasEditing = noteHoverPreview.classList.contains("is-editing");
	const restoreTarget = lastInlineEditorFocus;
	window.clearTimeout(noteHoverTimer);
	noteHoverPreview.hidden = true;
	noteHoverPreview.classList.remove("is-editing");
	noteHoverPreview.setAttribute("role", "tooltip");
	noteHoverPreview.removeAttribute("aria-label");
	noteHoverPreview.replaceChildren();
	lastInlineEditorFocus = null;
	if (wasEditing) requestAnimationFrame(() => (restoreTarget?.isConnected ? restoreTarget : readerDocument).focus());
}

function scheduleNoteHoverHide() {
	if (noteHoverPreview.classList.contains("is-editing")) return;
	window.clearTimeout(noteHoverTimer);
	noteHoverTimer = window.setTimeout(hideNoteHoverPreview, 180);
}

function openInlineNoteEditor(note: SavedNote, x = noteHoverX, y = noteHoverY) {
	window.clearTimeout(noteHoverTimer);
	if (!noteHoverPreview.classList.contains("is-editing")) {
		const active = document.activeElement;
		lastInlineEditorFocus = active instanceof HTMLElement && active !== document.body ? active : readerDocument;
	}
	noteHoverPreview.classList.add("is-editing");
	noteHoverPreview.setAttribute("role", "group");
	noteHoverPreview.setAttribute("aria-label", `Edit annotation in ${note.section}`);
	noteHoverPreview.style.setProperty("--note-color", annotationColors[note.color]);

	let selectedColor = note.color;
	const form = document.createElement("form");
	const textarea = document.createElement("textarea");
	textarea.value = note.note;
	textarea.placeholder = "Add a note…";
	textarea.setAttribute("aria-label", "Note text");
	textarea.setAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
	const colorPicker = document.createElement("div");
	colorPicker.className = "inline-highlight-colors";
	colorPicker.setAttribute("role", "group");
	colorPicker.setAttribute("aria-label", "Highlight color");
	for (const color of Object.keys(annotationColors) as NoteColor[]) {
		const colorButton = document.createElement("button");
		colorButton.type = "button";
		colorButton.title = `${color[0].toUpperCase()}${color.slice(1)}`;
		colorButton.setAttribute("aria-label", `Use ${color} highlight`);
		colorButton.setAttribute("aria-pressed", String(color === selectedColor));
		const dot = document.createElement("span");
		dot.className = `color-dot ${color}`;
		colorButton.append(dot);
		colorButton.addEventListener("click", () => {
			selectedColor = color;
			noteHoverPreview.style.setProperty("--note-color", annotationColors[color]);
			colorPicker.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button === colorButton)));
		});
		colorPicker.append(colorButton);
	}
	const actions = document.createElement("div");
	actions.className = "note-hover-actions";
	const cancel = document.createElement("button");
	cancel.type = "button";
	cancel.textContent = "Cancel";
	const remove = document.createElement("button");
	remove.type = "button";
	remove.className = "delete-inline-note";
	remove.textContent = "Delete";
	const save = document.createElement("button");
	save.type = "submit";
	save.className = "save-inline-note";
	save.textContent = "Save";
	actions.append(cancel, remove, save);
	form.append(textarea, colorPicker, actions);
	noteHoverPreview.replaceChildren(form);
	noteHoverPreview.hidden = false;
	positionNoteHoverPreview(x, y);
	textarea.focus();
	textarea.select();

	cancel.addEventListener("click", hideNoteHoverPreview);
	remove.addEventListener("click", () => {
		hideNoteHoverPreview();
		deleteNote(note);
	});
	textarea.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			form.requestSubmit();
		}
	});
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		note.note = textarea.value.trim();
		note.color = selectedColor;
		savePreferredColor(selectedColor);
		saveNotes();
		renderNotes();
		hideNoteHoverPreview();
		showToast(note.note ? "Note updated." : "Highlight updated.");
	});
}

function showNoteHoverPreview(note: SavedNote, x: number, y: number) {
	if (noteHoverPreview.classList.contains("is-editing")) return;
	window.clearTimeout(noteHoverTimer);
	noteHoverX = x;
	noteHoverY = y;
	const text = document.createElement("span");
	text.className = note.note ? "note-preview-text" : "highlight-label";
	text.textContent = note.note || "Highlight";
	noteHoverPreview.style.setProperty("--note-color", annotationColors[note.color]);
	noteHoverPreview.setAttribute("role", "tooltip");
	noteHoverPreview.replaceChildren(text);
	noteHoverPreview.hidden = false;
	positionNoteHoverPreview(x, y);
}

articleBody.addEventListener("pointermove", (event) => {
	if (event.pointerType && event.pointerType !== "mouse") return;
	if ((event.target as Element).closest(".note-marker")) {
		scheduleNoteHoverHide();
		return;
	}
	if (noteHoverFrame || noteHoverPreview.classList.contains("is-editing")) return;
	const { clientX, clientY } = event;
	noteHoverFrame = requestAnimationFrame(() => {
		noteHoverFrame = 0;
		const match = noteAtOffset(articleOffsetFromPoint(clientX, clientY));
		if (match) showNoteHoverPreview(match, clientX, clientY);
		else scheduleNoteHoverHide();
	});
});

articleBody.addEventListener("contextmenu", (event) => {
	if ((event.target as Element).closest("a, button, input, textarea")) return;
	const note = noteAtOffset(articleOffsetFromPoint(event.clientX, event.clientY));
	if (!note) return;
	event.preventDefault();
	openInlineNoteEditor(note, event.clientX, event.clientY);
});

articleBody.addEventListener("pointerleave", scheduleNoteHoverHide);
noteHoverPreview.addEventListener("pointerenter", () => window.clearTimeout(noteHoverTimer));
noteHoverPreview.addEventListener("pointerleave", scheduleNoteHoverHide);

function focusNote(note: SavedNote, closeDrawer = true) {
	const location = resolveNote(note);
	if (!location) {
		showToast("This highlight could not be found in the current guide.");
		return;
	}
	const range = rangeFromOffsets(location.start, location.end);
	if (!range) return;
	const target = range.startContainer.parentElement;
	target?.scrollIntoView({ behavior: "smooth", block: "center" });
	setHighlight("active-note", [range]);
	window.clearTimeout(activeNoteTimer);
	activeNoteTimer = window.setTimeout(() => setHighlight("active-note", []), 1800);
	if (closeDrawer) closePanels(false);
}

function positionNoteComposer() {
	if (noteComposer.hidden || innerWidth <= 640 || !selectionRect) return;
	const width = noteComposer.offsetWidth;
	const height = noteComposer.offsetHeight;
	const left = Math.max(8, Math.min(selectionRect.left + selectionRect.width / 2 - width / 2, innerWidth - width - 8));
	const spaceAbove = selectionRect.top - 12;
	const top = spaceAbove >= height
		? selectionRect.top - height - 10
		: Math.min(innerHeight - height - 8, selectionRect.bottom + 10);
	noteComposer.style.left = `${left}px`;
	noteComposer.style.top = `${Math.max(8, top)}px`;
}

function openNoteComposer() {
	if (!pendingSelection) return;
	lastComposerTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : readerDocument;
	selectedQuote.textContent = `“${pendingSelection.quote}”`;
	noteText.value = "";
	noteForm.querySelector<HTMLInputElement>(`input[name="note-color"][value="${preferredNoteColor}"]`)!.checked = true;
	selectionTools.hidden = true;
	noteComposer.hidden = false;
	positionNoteComposer();
	setTimeout(() => noteText.focus(), 0);
}

function closeNoteComposer() {
	const wasOpen = !noteComposer.hidden;
	const restoreTarget = lastComposerTrigger;
	noteComposer.hidden = true;
	noteComposer.style.removeProperty("left");
	noteComposer.style.removeProperty("top");
	lastComposerTrigger = null;
	if (wasOpen) requestAnimationFrame(() => {
		const target = restoreTarget?.isConnected && restoreTarget.offsetParent !== null ? restoreTarget : readerDocument;
		target.focus();
	});
}

function showSelectionTools() {
	const selection = window.getSelection();
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
		selectionTools.hidden = true;
		return;
	}
	const range = selection.getRangeAt(0);
	const offsets = offsetsFromRange(range);
	if (!offsets) {
		selectionTools.hidden = true;
		return;
	}
	pendingSelection = selectionAnchor(offsets);
	selectionRect = range.getBoundingClientRect();
	selectionTools.hidden = false;
	const width = selectionTools.offsetWidth;
	const height = selectionTools.offsetHeight;
	const left = Math.max(8, Math.min(selectionRect.left + selectionRect.width / 2 - width / 2, innerWidth - width - 8));
	const top = Math.max(70, selectionRect.top - height - 10);
	selectionTools.style.left = `${left}px`;
	selectionTools.style.top = `${top}px`;
}

articleBody.addEventListener("pointerup", () => setTimeout(showSelectionTools));
articleBody.addEventListener("keyup", (event) => {
	if (!event.key.startsWith("Arrow") && event.key !== "Shift") return;
	setTimeout(() => {
		showSelectionTools();
		if (event.key.startsWith("Arrow") && event.shiftKey && !selectionTools.hidden) {
			selectionTools.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
		}
	});
});

selectionTools.addEventListener("keydown", (event) => {
	const buttons = [...selectionTools.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
	const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
	if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && index >= 0) {
		event.preventDefault();
		buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
	} else if (event.key === "Escape") {
		event.preventDefault();
		event.stopPropagation();
		selectionTools.hidden = true;
		readerDocument.focus();
	}
});

document.addEventListener("pointerdown", (event) => {
	const target = event.target as Node;
	const targetElement = event.target as Element;
	if (!selectionTools.contains(target) && !articleBody.contains(target)) selectionTools.hidden = true;
	if (!noteComposer.hidden && !noteComposer.contains(target) && !selectionTools.contains(target)) closeNoteComposer();
	if (noteHoverPreview.classList.contains("is-editing") && !noteHoverPreview.contains(target)) hideNoteHoverPreview();
	if (event.button === 0 && !targetElement.closest(".note-card-actions")) {
		notesList.querySelectorAll(".note-card.show-actions").forEach((card) => card.classList.remove("show-actions"));
	}
});

selectionTools.querySelectorAll<HTMLButtonElement>("[data-selection-action]").forEach((button) => {
	button.addEventListener("click", () => {
		if (!pendingSelection) return;
		if (button.dataset.selectionAction === "highlight") {
			addNote(pendingSelection, "", preferredNoteColor);
		} else {
			openNoteComposer();
		}
	});
});

document.querySelector("#close-note-composer")?.addEventListener("click", closeNoteComposer);
document.querySelector("#cancel-note")?.addEventListener("click", closeNoteComposer);

noteText.addEventListener("keydown", (event) => {
	if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
		event.preventDefault();
		noteForm.requestSubmit();
	}
});

noteForm.addEventListener("submit", (event) => {
	event.preventDefault();
	if (!pendingSelection) return;
	const color = new FormData(noteForm).get("note-color") as NoteColor;
	if (!(["yellow", "blue", "green"] as string[]).includes(color)) return;
	addNote(pendingSelection, noteText.value, color);
	closeNoteComposer();
});

document.querySelector("#export-notes")?.addEventListener("click", () => {
	const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), notes }, null, 2);
	const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `learn-odin-notes-${new Date().toISOString().slice(0, 10)}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 0);
	showToast(`${notes.length} annotation${notes.length === 1 ? "" : "s"} exported.`);
});

importNotesButton.addEventListener("click", () => importNotesInput.click());

importNotesInput.addEventListener("change", async () => {
	const file = importNotesInput.files?.[0];
	importNotesInput.value = "";
	if (!file) return;
	try {
		const parsed = JSON.parse(await file.text()) as unknown;
		const source = parsed && typeof parsed === "object" && "notes" in parsed
			? (parsed as { notes: unknown }).notes
			: parsed;
		const imported = normalizeNotes(source);
		const existingIds = new Set(notes.map(({ id }) => id));
		const additions: SavedNote[] = [];
		for (const note of imported) {
			if (existingIds.has(note.id)) continue;
			existingIds.add(note.id);
			additions.push(note);
		}
		if (!additions.length) {
			showToast(imported.length ? "These annotations are already imported." : "No valid annotations found.");
			return;
		}
		notes = [...additions, ...notes];
		saveNotes();
		renderNotes();
		showToast(`${additions.length} annotation${additions.length === 1 ? "" : "s"} imported.`);
	} catch {
		showToast("That notes file could not be imported.");
	}
});

function clearSearchHighlight() {
	setHighlight("search-result", []);
}

function highlightSearch(query: string) {
	if (!query) {
		clearSearchHighlight();
		return 0;
	}
	const haystack = articleText.toLocaleLowerCase();
	const needle = query.toLocaleLowerCase();
	const ranges: Range[] = [];
	let cursor = 0;
	while (cursor < haystack.length && ranges.length < 250) {
		const start = haystack.indexOf(needle, cursor);
		if (start === -1) break;
		const range = rangeFromOffsets(start, start + query.length);
		if (range) ranges.push(range);
		cursor = start + Math.max(query.length, 1);
	}
	setHighlight("search-result", ranges);
	return ranges.length;
}

function appendHighlightedText(parent: HTMLElement, text: string, query: string) {
	const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
	if (index === -1) {
		parent.textContent = text;
		return;
	}
	parent.append(document.createTextNode(text.slice(0, index)));
	const mark = document.createElement("mark");
	mark.textContent = text.slice(index, index + query.length);
	parent.append(mark, document.createTextNode(text.slice(index + query.length)));
}

let activeSearchResult = -1;

function setActiveSearchResult(index: number) {
	const buttons = [...searchResults.querySelectorAll<HTMLButtonElement>(".search-result")];
	buttons.forEach((button) => {
		button.classList.remove("is-active");
		button.setAttribute("aria-selected", "false");
	});
	if (!buttons.length || index < 0) {
		activeSearchResult = -1;
		searchInput.removeAttribute("aria-activedescendant");
		return;
	}
	activeSearchResult = (index + buttons.length) % buttons.length;
	const active = buttons[activeSearchResult];
	active.classList.add("is-active");
	active.setAttribute("aria-selected", "true");
	searchInput.setAttribute("aria-activedescendant", active.id);
	active.scrollIntoView({ block: "nearest" });
}

function search(query: string) {
	const clean = query.trim();
	if (!clean) {
		searchSummary.textContent = "Type to search";
		searchResults.replaceChildren();
		setActiveSearchResult(-1);
		clearSearchHighlight();
		return;
	}

	const lower = clean.toLocaleLowerCase();
	const matches = searchSections
		.filter(({ title, text }) => title.toLocaleLowerCase().includes(lower) || text.toLocaleLowerCase().includes(lower))
		.sort((a, b) => {
			const aTitle = a.title.toLocaleLowerCase();
			const bTitle = b.title.toLocaleLowerCase();
			return Number(bTitle.startsWith(lower)) - Number(aTitle.startsWith(lower));
		})
		.slice(0, 50);
	const occurrenceCount = highlightSearch(clean);
	searchSummary.textContent = `${occurrenceCount}${occurrenceCount >= 250 ? "+" : ""} match${occurrenceCount === 1 ? "" : "es"}`;

	const fragment = document.createDocumentFragment();
	for (const [resultIndex, match] of matches.entries()) {
		const button = document.createElement("button");
		button.className = "search-result";
		button.id = `search-result-${resultIndex}`;
		button.type = "button";
		button.tabIndex = -1;
		button.setAttribute("role", "option");
		button.setAttribute("aria-selected", "false");
		const title = document.createElement("strong");
		appendHighlightedText(title, match.title, clean);

		const hit = match.text.toLocaleLowerCase().indexOf(lower);
		const start = Math.max(0, hit - 48);
		const end = Math.min(match.text.length, hit + clean.length + 90);
		const snippetText = `${start > 0 ? "…" : ""}${match.text.slice(start, end)}${end < match.text.length ? "…" : ""}`;
		const snippet = document.createElement("span");
		appendHighlightedText(snippet, snippetText, clean);
		button.append(title, snippet);
		button.addEventListener("pointerenter", () => {
			const buttons = [...searchResults.querySelectorAll(".search-result")];
			setActiveSearchResult(buttons.indexOf(button));
		});
		button.addEventListener("click", () => {
			commandPalette.close();
			match.heading.tabIndex = -1;
			match.heading.scrollIntoView({ behavior: "smooth", block: "start" });
			match.heading.focus({ preventScroll: true });
			closePanels();
		});
		fragment.append(button);
	}

	if (!matches.length) {
		const empty = document.createElement("p");
		empty.className = "notes-instruction";
		empty.textContent = "No matching sections.";
		fragment.append(empty);
	}
	searchResults.replaceChildren(fragment);
	setActiveSearchResult(matches.length ? 0 : -1);
}

let searchTimer = 0;
searchInput.addEventListener("input", () => {
	window.clearTimeout(searchTimer);
	searchTimer = window.setTimeout(() => search(searchInput.value), 80);
});

function openSearch() {
	if (!noteComposer.hidden) return;
	hideNoteHoverPreview();
	closePanels(false);
	if (!commandPalette.open) commandPalette.showModal();
	searchInput.focus();
	searchInput.select();
}

function resetSearch() {
	searchInput.value = "";
	search("");
}

document.querySelector("#open-search")?.addEventListener("click", openSearch);
commandPalette.addEventListener("close", resetSearch);
commandPalette.addEventListener("click", (event) => {
	if (event.target === commandPalette) commandPalette.close();
});
searchInput.addEventListener("keydown", (event) => {
	if (event.key === "ArrowDown" || event.key === "ArrowUp") {
		event.preventDefault();
		setActiveSearchResult(activeSearchResult + (event.key === "ArrowDown" ? 1 : -1));
	} else if (event.key === "Enter" && activeSearchResult >= 0) {
		event.preventDefault();
		searchResults.querySelectorAll<HTMLButtonElement>(".search-result")[activeSearchResult]?.click();
	}
});

function focusableElements(container: HTMLElement) {
	return [...container.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), textarea, select, summary, [tabindex]:not([tabindex="-1"])')]
		.filter((element) => !element.hasAttribute("disabled") && !element.hidden && element.offsetParent !== null);
}

function activeKeyboardSurface() {
	if (document.body.classList.contains("navigation-open")) return readerSidebar;
	return null;
}

document.addEventListener("keydown", (event) => {
	const target = event.target as HTMLElement;
	const isTyping = /INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable;
	const surface = activeKeyboardSurface();
	if (event.key === "Tab" && surface) {
		const focusable = focusableElements(surface);
		const first = focusable[0];
		const last = focusable.at(-1);
		const active = document.activeElement;
		if (first && last && (!surface.contains(active) || active === surface || (event.shiftKey ? active === first : active === last))) {
			event.preventDefault();
			(event.shiftKey ? last : first).focus();
		}
		return;
	}
	if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
		event.preventDefault();
		openSearch();
	} else if (event.altKey && !event.metaKey && !event.ctrlKey) {
		const shortcut = event.key.toLocaleLowerCase();
		if (["c", "n", "t"].includes(shortcut) || (!isTyping && ["h", "m"].includes(shortcut))) event.preventDefault();
		if (shortcut === "c") togglePanel("navigation");
		else if (shortcut === "n") togglePanel("notes");
		else if (shortcut === "t") toggleTheme();
		else if (!isTyping && (shortcut === "h" || shortcut === "m")) {
			showSelectionTools();
			if (!pendingSelection || selectionTools.hidden) return;
			selectionTools.querySelector<HTMLButtonElement>(`[data-selection-action="${shortcut === "h" ? "highlight" : "note"}"]`)?.click();
		}
	} else if (event.key === "/" && !isTyping) {
		event.preventDefault();
		openSearch();
	} else if (event.key === "Escape") {
		selectionTools.hidden = true;
		if (noteHoverPreview.classList.contains("is-editing")) {
			event.preventDefault();
			hideNoteHoverPreview();
		} else if (!noteComposer.hidden) {
			event.preventDefault();
			closeNoteComposer();
		} else if (commandPalette.open) {
			event.preventDefault();
			commandPalette.close();
		} else {
			closePanels();
		}
	}
});

function togglePanel(panel: "navigation" | "notes") {
	if (document.body.classList.contains(`${panel}-open`)) closePanels();
	else openPanel(panel);
}

function openPanel(panel: "navigation" | "notes") {
	lastPanelTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	document.body.classList.toggle("navigation-open", panel === "navigation");
	document.body.classList.toggle("notes-open", panel === "notes");
	document.querySelector("#open-navigation")?.setAttribute("aria-expanded", String(panel === "navigation"));
	document.querySelector("#open-notes")?.setAttribute("aria-expanded", String(panel === "notes"));
	scrim.hidden = panel === "notes";
	requestAnimationFrame(() => (panel === "notes" ? notesSearch : readerSidebar).focus());
}

function closePanels(restoreFocus = true) {
	const wasOpen = document.body.classList.contains("navigation-open") || document.body.classList.contains("notes-open");
	document.body.classList.remove("navigation-open", "notes-open");
	document.querySelector("#open-navigation")?.setAttribute("aria-expanded", "false");
	document.querySelector("#open-notes")?.setAttribute("aria-expanded", "false");
	scrim.hidden = true;
	if (wasOpen && restoreFocus) lastPanelTrigger?.focus();
	lastPanelTrigger = null;
}

document.querySelector("#open-navigation")?.addEventListener("click", () => togglePanel("navigation"));
document.querySelector("#open-notes")?.addEventListener("click", () => togglePanel("notes"));
document.querySelectorAll("[data-close-panels]").forEach((button) => button.addEventListener("click", () => closePanels()));
scrim.addEventListener("click", () => closePanels());

function toggleTheme() {
	const dark = !document.body.classList.contains("dark-mode");
	document.body.classList.toggle("dark-mode", dark);
	document.documentElement.classList.toggle("dark-mode", dark);
	try {
		localStorage.setItem("theme", dark ? "dark" : "light");
	} catch {}
}

document.querySelector("#theme-toggle")?.addEventListener("click", toggleTheme);

function updateProgress() {
	const max = document.documentElement.scrollHeight - innerHeight;
	const progress = max > 0 ? Math.min(100, Math.max(0, (scrollY / max) * 100)) : 0;
	progressBar.style.width = `${progress}%`;
}

addEventListener("scroll", updateProgress, { passive: true });
addEventListener("resize", () => {
	updateProgress();
	positionNoteComposer();
	if (innerWidth > 900 && document.body.classList.contains("navigation-open")) closePanels(false);
});

function showToast(
	message: string,
	options?: { label: string; action: () => void; duration?: number },
) {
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
	toastTimer = window.setTimeout(() => {
		toast.hidden = true;
		toastAction.onclick = null;
	}, options?.duration ?? 2200);
}
