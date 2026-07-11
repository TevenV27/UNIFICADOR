import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

/** @type {{ id: string, file: File, name: string, size: number }[]} */
let pdfFiles = [];

/** @type {import('sortablejs').default | null} */
let sortable = null;

/** @type {import('pdfjs-dist').PDFDocumentProxy | null} */
let currentPreviewDoc = null;
let currentPreviewPage = 1;
let currentPreviewId = null;

const $ = (sel) => document.querySelector(sel);

const dropzone = $('#dropzone');
const fileInput = $('#fileInput');
const browseBtn = $('#browseBtn');
const listSection = $('#listSection');
const fileList = $('#fileList');
const fileCount = $('#fileCount');
const mergeBtn = $('#mergeBtn');
const addMoreBtn = $('#addMoreBtn');
const previewModal = $('#previewModal');
const previewTitle = $('#previewTitle');
const previewCanvas = $('#previewCanvas');
const previewLoading = $('#previewLoading');
const pageInfo = $('#pageInfo');
const prevPageBtn = $('#prevPage');
const nextPageBtn = $('#nextPage');
const closePreviewBtn = $('#closePreview');
const toast = $('#toast');

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function showToast(message, type = 'info') {
  toast.textContent = message;
  toast.className = `toast toast--${type}`;
  toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 3500);
}

function isPdf(file) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function addFiles(fileListInput) {
  const incoming = Array.from(fileListInput).filter(isPdf);

  if (incoming.length === 0) {
    showToast('Solo se aceptan archivos PDF', 'error');
    return;
  }

  const rejected = fileListInput.length - incoming.length;
  if (rejected > 0) {
    showToast(`${rejected} archivo(s) ignorado(s): no son PDF`, 'error');
  }

  for (const file of incoming) {
    pdfFiles.push({
      id: generateId(),
      file,
      name: file.name,
      size: file.size,
    });
  }

  renderList();
  showToast(`${incoming.length} PDF añadido(s)`, 'success');
}

function removeFile(id) {
  pdfFiles = pdfFiles.filter((f) => f.id !== id);

  if (currentPreviewId === id) {
    closePreview();
  }

  renderList();
}

function renderList() {
  const count = pdfFiles.length;
  fileCount.textContent = String(count);
  listSection.hidden = count === 0;
  mergeBtn.disabled = count < 2;

  fileList.innerHTML = pdfFiles
    .map(
      (item, index) => `
    <li class="file-item" data-id="${item.id}">
      <span class="file-item__drag" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="currentColor">
          <circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/>
          <circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>
          <circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>
        </svg>
      </span>
      <span class="file-item__index">${index + 1}</span>
      <div class="file-item__info" data-preview="${item.id}" title="Clic para vista previa">
        <div class="file-item__name">${escapeHtml(item.name)}</div>
        <div class="file-item__meta">${formatSize(item.size)}</div>
      </div>
      <div class="file-item__actions">
        <button type="button" class="icon-btn" data-preview="${item.id}" title="Vista previa">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
        <button type="button" class="icon-btn icon-btn--danger" data-remove="${item.id}" title="Eliminar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    </li>
  `
    )
    .join('');

  initSortable();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function initSortable() {
  if (sortable) {
    sortable.destroy();
  }

  sortable = Sortable.create(fileList, {
    animation: 180,
    handle: '.file-item__drag',
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    onEnd(evt) {
      if (evt.oldIndex === evt.newIndex) return;
      const moved = pdfFiles.splice(evt.oldIndex, 1)[0];
      pdfFiles.splice(evt.newIndex, 0, moved);
      renderList();
    },
  });
}

async function openPreview(id) {
  const item = pdfFiles.find((f) => f.id === id);
  if (!item) return;

  currentPreviewId = id;
  currentPreviewPage = 1;
  previewTitle.textContent = item.name;
  previewModal.hidden = false;
  document.body.style.overflow = 'hidden';

  document.querySelectorAll('.file-item').forEach((el) => {
    el.classList.toggle('file-item--selected', el.dataset.id === id);
  });

  await loadPreviewPage(item);
}

function closePreview() {
  previewModal.hidden = true;
  document.body.style.overflow = '';
  currentPreviewDoc = null;
  currentPreviewId = null;

  document.querySelectorAll('.file-item--selected').forEach((el) => {
    el.classList.remove('file-item--selected');
  });
}

async function loadPreviewPage(item) {
  previewLoading.hidden = false;
  prevPageBtn.disabled = true;
  nextPageBtn.disabled = true;

  try {
    const arrayBuffer = await item.file.arrayBuffer();

    if (currentPreviewDoc) {
      await currentPreviewDoc.destroy();
    }

    currentPreviewDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    await renderPage(currentPreviewPage);
  } catch (err) {
    console.error(err);
    showToast('No se pudo cargar la vista previa', 'error');
    closePreview();
  } finally {
    previewLoading.hidden = true;
  }
}

async function renderPage(pageNum) {
  if (!currentPreviewDoc) return;

  const page = await currentPreviewDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = previewCanvas;
  const context = canvas.getContext('2d');

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  await page.render({ canvasContext: context, viewport }).promise;

  const total = currentPreviewDoc.numPages;
  pageInfo.textContent = `Página ${pageNum} de ${total}`;
  prevPageBtn.disabled = pageNum <= 1;
  nextPageBtn.disabled = pageNum >= total;
}

async function mergeAndDownload() {
  if (pdfFiles.length < 2) {
    showToast('Necesitas al menos 2 PDF para unirlos', 'error');
    return;
  }

  mergeBtn.disabled = true;
  const originalLabel = mergeBtn.innerHTML;
  mergeBtn.innerHTML = `
    <div class="spinner" style="width:18px;height:18px;border-width:2px"></div>
    Uniendo…
  `;

  try {
    const { PDFDocument } = PDFLib;
    const mergedPdf = await PDFDocument.create();

    for (const item of pdfFiles) {
      const bytes = await item.file.arrayBuffer();
      const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      pages.forEach((page) => mergedPdf.addPage(page));
    }

    const mergedBytes = await mergedPdf.save();
    const blob = new Blob([mergedBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `unificado-${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    showToast('PDF unificado descargado correctamente', 'success');
  } catch (err) {
    console.error(err);
    showToast('Error al unir los PDF. Revisa que no estén corruptos.', 'error');
  } finally {
    mergeBtn.disabled = pdfFiles.length < 2;
    mergeBtn.innerHTML = originalLabel;
  }
}

/* Event listeners */
browseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.click();
});

dropzone.addEventListener('click', () => fileInput.click());

addMoreBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  if (fileInput.files?.length) {
    addFiles(fileInput.files);
    fileInput.value = '';
  }
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dropzone--active');
});

dropzone.addEventListener('dragleave', () => {
  dropzone.classList.remove('dropzone--active');
});

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dropzone--active');
  if (e.dataTransfer?.files?.length) {
    addFiles(e.dataTransfer.files);
  }
});

fileList.addEventListener('click', (e) => {
  const previewTarget = e.target.closest('[data-preview]');
  if (previewTarget) {
    openPreview(previewTarget.dataset.preview);
    return;
  }

  const removeTarget = e.target.closest('[data-remove]');
  if (removeTarget) {
    removeFile(removeTarget.dataset.remove);
  }
});

mergeBtn.addEventListener('click', mergeAndDownload);

closePreviewBtn.addEventListener('click', closePreview);
previewModal.querySelector('[data-close]').addEventListener('click', closePreview);

prevPageBtn.addEventListener('click', async () => {
  if (currentPreviewPage > 1) {
    currentPreviewPage--;
    await renderPage(currentPreviewPage);
  }
});

nextPageBtn.addEventListener('click', async () => {
  if (currentPreviewDoc && currentPreviewPage < currentPreviewDoc.numPages) {
    currentPreviewPage++;
    await renderPage(currentPreviewPage);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !previewModal.hidden) {
    closePreview();
  }
});
