import { Player, Controls, Editor } from '@replay/replayer';

const dropZone = document.getElementById('drop-zone')!;
const fileInput = document.getElementById('file-input') as HTMLInputElement;
const playerContainer = document.getElementById('player-container')!;

let player: Player | null = null;
let editor: Editor | null = null;
let editMode = false;

function showPlayer(): Player {
  dropZone.style.display = 'none';
  playerContainer.classList.add('loaded');

  if (!player) {
    player = new Player(playerContainer, {
      padding: 16,
      windowChrome: 'macos',
    });
  }
  return player;
}

async function loadRecording(text: string): Promise<void> {
  console.log('[replay] loading recording, length:', text.length);
  const p = showPlayer();
  await p.load(text);
  console.log('[replay] loaded, duration:', p.getDuration(), 'ms, frames:', p.getFrameCount());

  // Add controls + edit button
  const existing = playerContainer.querySelector('.replay-controls');
  if (!existing) {
    const controls = new Controls(p);
    playerContainer.appendChild(controls.element);

    // Add edit toggle button
    const editBtn = document.createElement('button');
    editBtn.className = 'replay-btn';
    editBtn.textContent = 'Edit';
    editBtn.style.marginLeft = '8px';
    editBtn.addEventListener('click', toggleEdit);
    controls.element.querySelector('.replay-controls-bar')!.appendChild(editBtn);

    // Add save button (hidden until edit mode)
    const saveBtn = document.createElement('button');
    saveBtn.className = 'replay-btn';
    saveBtn.id = 'save-btn';
    saveBtn.textContent = 'Save';
    saveBtn.style.marginLeft = '4px';
    saveBtn.style.display = 'none';
    saveBtn.addEventListener('click', saveEdits);
    controls.element.querySelector('.replay-controls-bar')!.appendChild(saveBtn);
  }

  editor = new Editor(p);
  p.play();
}

function toggleEdit(): void {
  if (!editor || !player) return;

  editMode = !editMode;
  const saveBtn = document.getElementById('save-btn');

  if (editMode) {
    player.pause();
    editor.enable();
    if (saveBtn) saveBtn.style.display = '';
    console.log('[replay] edit mode ON — click on text to edit, Escape to exit');
  } else {
    editor.disable();
    if (saveBtn) saveBtn.style.display = 'none';
    console.log('[replay] edit mode OFF');
  }
}

function saveEdits(): void {
  if (!editor || !player) return;

  const raw = player.getRawNdjson();
  const edited = editor.bake(raw);

  // Download as file
  const blob = new Blob([edited], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'edited.replay';
  a.click();
  URL.revokeObjectURL(url);

  console.log('[replay] saved edited recording with', editor.getEdits().length, 'edits');
}

// Click to open file dialog
dropZone.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) file.text().then(loadRecording);
});

// Drag and drop
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  const file = e.dataTransfer?.files[0];
  if (file) file.text().then(loadRecording);
});

// Auto-load test.replay if available
fetch('/test.replay')
  .then(r => r.ok ? r.text() : null)
  .then(text => { if (text) loadRecording(text); })
  .catch(err => console.error('[replay] auto-load failed:', err));

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  // Don't intercept when editor is active (it handles its own keys)
  if (editMode) return;
  if (!player) return;

  switch (e.key) {
    case ' ':
      e.preventDefault();
      player.toggle();
      break;
    case 'ArrowRight':
      if (e.shiftKey) {
        player.seek(player.getCurrentTime() + 5000);
      } else {
        player.stepForward();
      }
      break;
    case 'ArrowLeft':
      if (e.shiftKey) {
        player.seek(player.getCurrentTime() - 5000);
      } else {
        player.stepBackward();
      }
      break;
    case 'e':
      toggleEdit();
      break;
    case '1':
      player.setSpeed(1);
      break;
    case '2':
      player.setSpeed(2);
      break;
    case '4':
      player.setSpeed(4);
      break;
  }
});
