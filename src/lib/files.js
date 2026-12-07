export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export function appForFile(name) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'docx') return 'writer';
  if (ext === 'xlsx') return 'sheets';
  if (ext === 'pptx') return 'slides';
  if (ext === 'pdf') return 'pdf';
  return null;
}

export function baseName(name) {
  return name.replace(/\.[^.]+$/, '');
}

export function loadState(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveState(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the in-memory document stays usable */
  }
}
