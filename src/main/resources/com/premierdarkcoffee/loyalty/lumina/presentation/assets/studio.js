// One review surface per request. The existing permission-checked links and
// comment form remain the only source of files, destinations and write access.
(() => {
  'use strict';
  if (typeof document.createElement('dialog').showModal !== 'function') return;
  const entries = [...document.querySelectorAll('.rs-entry')];
  if (!entries.length) return;
  const clock = value => {
    const time = Math.floor(Number.isFinite(value) ? Math.max(0, value) : 0);
    return [Math.floor(time / 60), time % 60].map(n => String(n).padStart(2, '0')).join(':');
  };
  function element(tag, className, text) {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }
  function action(label, className, run) {
    const button = element('button', className, label);
    button.type = 'button';
    button.addEventListener('click', run);
    return button;
  }
  const icon = d => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="${d}"/></svg>`;
  const expand = icon('M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5');
  const dialog = document.createElement('dialog');
  dialog.className = 'rs-studio';
  dialog.setAttribute('aria-labelledby', 'rs-title');
  // Only fixed UI strings go into this template. User text is inserted as text nodes.
  dialog.innerHTML = `
    <div class="rs-layout">
      <div class="rs-header">
        <span class="rs-logo">${icon('M6 7V4h14v12h-3M3 8h13v12H3z M8 12l4 2-4 2z')}</span>
        <div class="rs-heading"><span>Estudio de revisión</span><h2 id="rs-title"></h2></div>
        <a class="rs-download" download aria-label="Descargar versión seleccionada" title="Descargar versión seleccionada">
          ${icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5')}<span>Descargar</span></a>
        <button type="button" class="rs-close" autofocus aria-label="Cerrar estudio">${icon('M6 6l12 12M6 18 18 6')}</button>
      </div>
      <div class="rs-desk">
        <div class="rs-main">
          <div class="rs-bar">
            <select aria-label="Versión seleccionada" class="rs-select"></select>
            <button class="rs-compare" type="button" aria-pressed="false">${icon('M3 5h18v14H3zM12 3v18')}Comparar</button>
            <button class="rs-expand" type="button" aria-label="Ampliar visor" title="Ampliar visor" aria-pressed="false">${expand}</button>
          </div>
          <div class="rs-stage" role="group" aria-label="Vista previa" aria-keyshortcuts="ArrowLeft ArrowRight">
            <div class="rs-pane rs-a" hidden><select aria-label="Versión de referencia"></select><div class="rs-holder"></div></div>
            <div class="rs-pane rs-b"><span class="rs-flag" hidden></span><div class="rs-holder"></div></div>
          </div>
          <div class="rs-foot">
            <div class="rs-marks" role="group" aria-label="Momentos comentados"></div>
            <div class="rs-zoom"><button type="button" aria-label="Reducir imagen">−</button><button type="button" title="Ajustar imagen">100 %</button><button type="button" aria-label="Ampliar imagen">+</button></div>
            <div class="rs-info" role="status"></div>
          </div>
        </div>
        <div class="rs-notes">
          <div class="rs-section"><h3>Comentarios</h3><span class="rs-total"></span></div>
          <div class="rs-filters" role="group" aria-label="Filtrar comentarios">
            <button type="button" data-group="version">Versión</button>
            <button type="button" data-group="open">Pendientes</button>
            <button type="button" data-group="all">Todos</button>
          </div>
          <div class="rs-stream" tabindex="0" role="region" aria-label="Conversación de la entrega"></div>
          <div class="rs-compose" hidden><button type="button" class="rs-back">‹ Volver a comentarios</button></div>
          <div class="rs-compose rs-resolver" hidden>
            <button type="button" class="rs-undo rs-text">‹ Volver a comentarios</button>
            <div class="rs-question"><strong></strong><p></p></div>
            <div class="rs-choice"></div>
          </div>
          <div class="rs-actions">
            <button type="button" class="rs-comment"></button>
            <button type="button" class="rs-decision">Ver decisión de entrega ${icon('M4 12h16m-6-6 6 6-6 6')}</button>
          </div>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);
  const get = selector => dialog.querySelector(selector);
  const primary = get('.rs-select'), reference = get('.rs-a select'), compare = get('.rs-compare');
  const comment = get('.rs-comment'), compose = get('.rs-compose'), stage = get('.rs-stage');
  const stream = get('.rs-stream'), info = get('.rs-info'), marks = get('.rs-marks');
  const zoomButtons = get('.rs-zoom').querySelectorAll('button');
  let files, notes, opener, destination, form, placeholder, decision;
  let current, other, media, mirror, group, zoom, focused;
  let offset = 0, autoDraft = false, resolving = null;
  const resolver = get('.rs-resolver');
  const queueLink = document.querySelector('a.rs-queue-link');
  if (queueLink) {
    const back = element('a', 'rs-inbox', '');
    back.href = queueLink.href;
    back.title = 'Volver a correcciones';
    back.setAttribute('aria-label', back.title);
    back.innerHTML = icon('M15 5l-7 7 7 7');
    get('.rs-logo').replaceWith(back);
  }
  const findFile = id => files.find(f => f.id === id);
  const isVideo = () => current.kind === 'video';
  const version = f => 'Versión ' + f.number;
  const fileTime = () => isVideo() && Number.isFinite(media.currentTime) ? media.currentTime : 0;
  const pause = () => { media?.pause?.(); mirror?.pause?.(); };
  function resetPlayer(player) {
    if (!player) return;
    player.pause?.();
    player.removeAttribute('src');
    player.load?.();
    player.remove();
  }
  function releaseMedia() {
    const old = [media, mirror];
    media = mirror = null;
    old.forEach(resetPlayer);
  }
  function sizeImages(delta) {
    zoom = delta ? Math.max(1, Math.min(3, zoom + delta)) : 1;
    stage.dataset.zoom = String(zoom);
    zoomButtons[0].disabled = zoom === 1;
    zoomButtons[1].textContent = zoom * 100 + ' %';
    zoomButtons[2].disabled = zoom === 3;
  }
  zoomButtons.forEach((button,i) => button.addEventListener('click', () => sizeImages((i - 1) / 2)));
  // Normalised coordinates let two different image sizes pan together.
  for (const holder of stage.querySelectorAll('.rs-holder')) {
    holder.addEventListener('scroll', () => {
      if (!other || isVideo() || zoom === 1) return;
      const peer = holder === media?.parentNode ? mirror?.parentNode : media?.parentNode;
      if (!peer) return;
      for (const [key, extent, size] of [['scrollLeft','scrollWidth','clientWidth'],['scrollTop','scrollHeight','clientHeight']]) {
        const pos = holder[key] * (peer[extent] - peer[size]) / Math.max(1, holder[extent] - holder[size]);
        if (Math.abs(peer[key] - pos) > 1) peer[key] = pos;
      }
    });
  }
  function updateClock() {
    if (!media) return;
    const time = Math.floor(fileTime());
    if (resolving) {
      const {capture} = resolving;
      capture.disabled = !media.readyState || !Number.isFinite(media.duration);
      capture.textContent = 'Usar ' + clock(time);
    }
    const draft = form?.elements;
    const label = draft && (draft.comment.value.trim() || draft.file.value || draft.correction?.checked) ? 'Retomar comentario' :
      isVideo() && media.readyState ? 'Comentar en ' + clock(time) : 'Comentar versión';
    if (comment.textContent !== label) comment.textContent = label;
    for (const mark of marks.querySelectorAll('button')) mark.setAttribute('aria-pressed', String(Number(mark.dataset.at) === time));
  }
  // The selected cut drives sound and transport. A shorter reference holds its
  // final frame. Differences between a marked issue and its fix use their own offset.
  function sync() {
    if (!mirror || !isVideo() || !mirror.readyState || !media.readyState) return;
    const target = media.currentTime + offset;
    const position = Math.max(0, Math.min(target, mirror.duration));
    if (Number.isFinite(position) && Math.abs(mirror.currentTime - position) > (media.paused ? .025 : .14)) {
      mirror.currentTime = position;
    }
    mirror.playbackRate = media.playbackRate;
    if (media.paused || media.ended || media.seeking || media.readyState < 3 || target < 0 || target >= mirror.duration) {
      mirror.pause();
    } else if (mirror.paused) {
      const player = mirror;
      player.play().catch(error => {
        if (player === mirror && error.name !== 'AbortError') info.textContent = 'Pausa el video para comparar los fotogramas.';
      });
    }
  }
  function place(file, side, time) {
    const video = file.kind === 'video';
    const player = document.createElement(video ? 'video' : 'img');
    const label = file.name + ' · ' + version(file);
    const main = side === 'b';
    if (main) media = player;
    else mirror = player;
    player.addEventListener('error', () => {
      if (player !== media && player !== mirror) return;
      pause();
      info.textContent = 'No se pudo abrir ' + version(file).toLowerCase() + '. Revisa tu conexión o descarga el archivo.';
    });
    if (video) {
      player.playsInline = true;
      player.preload = 'metadata';
      player.controls = main;
      player.muted = !main;
      player.setAttribute('aria-label', label);
      player.addEventListener('loadedmetadata', () => {
        if (player !== media && player !== mirror) return;
        if (main && time > 0) {
          player.currentTime = Math.min(time, player.duration);
          if (time > player.duration) info.textContent = 'Esta versión termina en ' + clock(player.duration) + '.';
        }
        sync(); updateClock();
      });
      if (main) {
        for (const event of ['play','playing','timeupdate','seeking','seeked','ratechange','pause','ended','waiting']) {
          player.addEventListener(event, () => {
            if (player !== media) return;
            if (event === 'waiting') mirror?.pause();
            else sync();
            updateClock();
          });
        }
      }
    } else player.alt = label;
    get('.rs-' + side + ' .rs-holder').replaceChildren(player);
    player.src = file.source;
  }
  function showFile(file, before = null, time = 0, shift = 0) {
    releaseMedia();
    current = file;
    other = before;
    offset = shift;
    primary.value = file.id;
    const address = new URL(file.source, location.origin);
    address.searchParams.set('download', '1');
    get('.rs-download').href = address.pathname + address.search;
    get('#rs-title').textContent = file.name;
    get('#rs-title').title = file.name;
    const peers = files.filter(f => f.family === file.family && f.kind === file.kind && f !== file);
    reference.replaceChildren(...peers.map(v => new Option('V' + v.number, v.id)));
    compare.hidden = !peers.length;
    compare.setAttribute('aria-pressed', String(Boolean(other)));
    get('.rs-a').hidden = !other;
    get('.rs-flag').hidden = !other;
    get('.rs-flag').textContent = 'V' + file.number;
    get('.rs-zoom').hidden = isVideo();
    stage.classList.toggle('rs-dual', Boolean(other));
    info.textContent = other ? (shift ? 'Alineadas por la corrección' : isVideo() ? 'Reproducción sincronizada' : 'Comparación de imágenes') : '';
    sizeImages(0);
    if (other) {
      reference.value = other.id;
      place(other, 'a', 0);
    }
    place(file, 'b', time);
    renderNotes();
    updateClock();
  }
  function focusMode(on) {
    dialog.classList.toggle('rs-wide', on);
    const button = get('.rs-expand');
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Mostrar comentarios' : 'Ampliar visor';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = on ? icon('M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5') : expand;
  }
  function goTo(node) {
    destination = node;
    dialog.close();
  }
  function cue(note, fixed = false) {
    const id = fixed ? note.fixed : note.file;
    const file = findFile(id);
    if (!file) return goTo(note.node);
    const raw = fixed ? note.fixAt : note.at;
    const time = raw === '' ? 0 : Number(raw);
    const original = fixed && findFile(note.file);
    const pair = original && original.family === file.family && original !== file && original.kind === file.kind;
    const shift = pair && note.at !== '' && raw !== '' ? Number(note.at) - time : 0;
    focused = note.node.id;
    if (file !== current || pair || offset) showFile(file, pair ? original : null, time, shift);
    else if (isVideo()) {
      pause();
      if (media.readyState) {
        media.currentTime = Math.min(time, media.duration);
        if (time > media.duration) info.textContent = 'Esta versión termina en ' + clock(media.duration) + '.';
        updateClock(); sync();
      } else showFile(file, other, time);
    }
    renderNotes();
    highlightNote();
  }
  function highlightNote() {
    const active = stream.querySelector('.rs-selected');
    if (active) {
      active.focus({preventScroll:true});
      stream.scrollTop = active.offsetTop - stream.offsetTop - 8;
    }
    if (window.matchMedia('(max-width:780px)').matches) get('.rs-layout').scrollTop = 0;
  }

  const filters = [...get('.rs-filters').children];
  function renderNotes() {
    const related = n => n.file === current.id || n.file === other?.id;
    const selected = notes.filter(n => group === 'all' || (group === 'version' ? related(n) : n.state === 'open'));
    if (queueLink && focused && window.matchMedia('(max-width:780px)').matches) {
      const i = selected.findIndex(n => n.node.id === focused);
      if (i > 0) selected.unshift(...selected.splice(i,1));
    }
    const pending = notes.filter(n => n.state === 'open').length;
    for (const filter of filters) {
      filter.setAttribute('aria-pressed', String(filter.dataset.group === group));
      if (filter.dataset.group === 'open') filter.textContent = 'Pendientes' + (pending ? ' · ' + pending : '');
    }
    get('.rs-total').textContent = String(selected.length);
    stream.replaceChildren();
    if (!selected.length) {
      const empty = element('div', 'rs-empty', '');
      empty.append(element('strong','',group === 'open' ? 'Sin correcciones pendientes' :
        group === 'version' ? 'Sin comentarios en esta versión' : 'Aún no hay comentarios'));
      if (group !== 'all' && notes.length) empty.append(action('Ver todos', 'rs-text', () => changeFilter('all')));
      stream.append(empty);
    }
    for (const note of selected) {
      const row = element('div', 'rs-note', '');
      row.tabIndex = -1;
      row.classList.toggle('rs-selected', note.node.id === focused);
      const by = element('div', 'rs-by', '');
      const initial = element('span', 'rs-initial', Array.from(note.author.trim())[0] || '·');
      initial.setAttribute('aria-hidden','true');
      const who = element('div','','');
      who.append(element('strong','',note.author), element('small','',note.when));
      by.append(initial, who);
      const file = findFile(note.file);
      const spot = note.at === '' ? '' : clock(Number(note.at));
      if (file) {
        const seek = action(spot || 'V' + file.number, 'rs-stamp', () => cue(note));
        seek.setAttribute('aria-label', [file.name,version(file),spot].filter(Boolean).join(' · '));
        by.append(seek);
      }
      const state = element('div', 'rs-state', '');
      state.append(element('span','', file ? (file.family === current.family ? '' : file.name + ' · ') + version(file) :
        note.file ? note.label : 'Toda la entrega'));
      if (note.state !== 'note') {
        const ready = note.state === 'open' && note.proposal;
        state.append(element('b', ready ? 'rs-ready' : 'rs-' + note.state, ready ? 'Por verificar' : note.state === 'open' ? 'Pendiente' : 'Resuelta'));
      }
      row.append(by, element('p','',note.body), state);
      if (note.fixed && findFile(note.fixed)) row.append(action('Ver corrección' + (note.fixAt !== '' ? ' · ' + clock(Number(note.fixAt)) : ''), 'rs-text', () => cue(note, true)));
      if (note.state === 'open') {
        if (canVerify(note)) row.append(action('Verificar cambio', 'rs-text', () => beginResolution(note)));
        else if (!note.proposal && uploadFor(note)) row.append(action('Subir versión', 'rs-text', () => startUpload(note)));
      }
      if (note.node.querySelector('form') || note.file && !file || note.fixed && !findFile(note.fixed)) {
        row.append(action('Ver detalle', 'rs-text', () => goTo(note.node)));
      }
      stream.append(row);
    }
    stream.scrollTop = 0;
    marks.replaceChildren();
    if (isVideo() && !resolving && !placeholder) {
      const list = notes.filter(n => n.file === current.id && n.at !== '').sort((a,b) => Number(a.at)-Number(b.at));
      if (list.length) marks.append(element('span','','Momentos'));
      for (const note of list) {
        const mark = action(clock(Number(note.at)), 'rs-mark', () => {
          if (group === 'open' && note.state !== 'open') group = 'version';
          cue(note);
        });
        mark.dataset.at = note.at;
        mark.title = note.body;
        mark.setAttribute('aria-label', mark.textContent + ' · ' + note.author + ' · ' + note.body.slice(0,80));
        marks.append(mark);
      }
    }
    marks.hidden = !marks.childElementCount;
    updateClock();
  }
  function changeFilter(value) {
    group = value;
    focused = '';
    renderNotes();
  }
  filters.forEach(button => button.addEventListener('click', () => changeFilter(button.dataset.group)));

  // Move the real form rather than copying secrets, making two submissions,
  // or putting an unpublished draft in browser storage.
  function writing(on) {
    if (on) {
      pause();
      const fields = form.elements;
      autoDraft = !fields.comment.value.trim() && !fields.seconds.value && !fields.correction?.checked && !fields.file.value;
      if (autoDraft) {
        fields.file.value = current.id;
        fields.seconds.value = isVideo() && media.readyState ? String(Math.floor(fileTime())) : '';
        const moment = form.querySelector('[data-draft-moment]');
        moment.hidden = fields.seconds.value === '';
        if (!moment.hidden) moment.querySelector('[role=status]').textContent = 'Comentario en ' + clock(fileTime());
      }
      placeholder = document.createComment('comment');
      form.before(placeholder);
      compose.append(form);
    } else if (placeholder) {
      if (autoDraft && !form.elements.comment.value.trim() && !form.elements.correction?.checked) {
        form.elements.file.value = '';
        form.elements.seconds.value = '';
        form.querySelector('[data-draft-moment]').hidden = true;
      }
      placeholder.replaceWith(form);
      placeholder = null;
      form.closest('details').open = true;
    }
    compose.hidden = !on;
    lockDesk(on);
    marks.hidden = on || !marks.childElementCount;
    if (on) form.elements.comment.focus();
    else if (dialog.open) {updateClock(); comment.focus();}
  }
  function lockDesk(on) {
    get('.rs-actions').hidden = on || (!decision && !form);
    get('.rs-filters').hidden = on;
    get('.rs-section').hidden = on;
    stream.hidden = on;
    primary.disabled = compare.disabled = reference.disabled = on;
    get('.rs-expand').disabled = on;
  }
  // Keep the company selected by the server. Only the list state may travel
  // with an upload or resolution, never a client-supplied return URL.
  function carryQueue(target, note) {
    if (!queueLink) return;
    const url = new URL(target.action);
    const params = new URLSearchParams(location.search);
    for (const k of ['via','scope','filter','q','page']) if (params.has(k)) url.searchParams.set(k, params.get(k));
    url.searchParams.set('comment', note.node.id.slice('comment-'.length));
    target.action = url.href;
  }
  const uploadFor = note => note.node.closest('[data-delivery-review]').querySelector('[data-file-upload]');
  function startUpload(note) {
    const upload = uploadFor(note);
    const label = findFile(note.file)?.name;
    if (!upload.elements.file.files.length) {
      if (note.asset && [...upload.elements.asset.options].some(o => o.value === note.asset)) {
        upload.elements.asset.value = note.asset;
        if (label) upload.elements.label.value = label;
      }
      carryQueue(upload, note);
    }
    goTo(upload);
  }
  const canVerify = note => note.state === 'open' && findFile(note.proposal) && note.node.querySelector('form.correction-form');
  function beginResolution(note) {
    const target = canVerify(note);
    if (!target || resolving || placeholder) return;
    const {file, moment} = target.elements;
    const marker = document.createComment('resolution');
    const original = findFile(note.file);
    const timing = moment?.closest('details');
    const capture = action('', 'rs-capture', () => {
      pause();
      const seconds = Math.floor(fileTime());
      moment.value = clock(seconds);
      moment.dispatchEvent(new Event('input', {bubbles:true}));
      offset = other && note.at !== '' ? Number(note.at) - seconds : 0;
      sync();
      if (other) info.textContent = 'Alineadas por la corrección';
      updateStamp();
    });
    const clear = action('Quitar', 'rs-text', () => {
      moment.value = '';
      moment.dispatchEvent(new Event('input', {bubbles:true}));
      offset = 0;
      sync();
      if (other) info.textContent = 'Reproducción sincronizada';
      updateStamp();
      capture.focus();
    });
    const stamp = element('span','','');
    stamp.setAttribute('role','status');
    const tools = element('div','rs-time','');
    tools.append(capture, stamp, clear);
    function updateStamp() {
      clear.hidden = !moment?.value;
      stamp.textContent = moment?.value ? 'Momento elegido · ' + moment.value : 'Momento opcional';
    }
    function selectCut() {
      const cut = findFile(file.value);
      if (!cut) return goTo(note.node);
      const pair = original && original.family === cut.family && original.kind === cut.kind;
      tools.hidden = cut.kind !== 'video' || !moment;
      updateStamp();
      showFile(cut, pair ? original : null, pair && note.at !== '' ? Number(note.at) : 0);
    }
    // Reuse the real permission-checked form, its CSRF and its validation.
    // Preserve any unfinished manual selection outside the studio on cancel.
    resolving = {note,target,marker,tools,capture,selectCut,value:file.value,
      previous:moment?.value,action:target.getAttribute('action')};
    target.before(marker);
    carryQueue(target,note);
    get('.rs-choice').append(target);
    if (timing) timing.before(tools);
    file.addEventListener('change', selectCut);
    get('.rs-question strong').textContent = [note.author, original && 'V' + original.number,
      note.at !== '' && clock(Number(note.at))].filter(Boolean).join(' · ');
    get('.rs-question p').textContent = note.body;
    lockDesk(true);
    resolver.hidden = false;
    file.value = note.proposal;
    file.dispatchEvent(new Event('change',{bubbles:true}));
    resolver.scrollTop = get('.rs-layout').scrollTop = 0;
    get('.rs-undo').focus({preventScroll:true});
  }
  function endResolution() {
    if (!resolving) return;
    const {target,note,marker,tools,selectCut,value,previous,action} = resolving;
    const {file,moment} = target.elements;
    resolving = null;
    file.removeEventListener('change',selectCut);
    tools.remove();
    target.setAttribute('action',action);
    marker.replaceWith(target);
    file.value = value;
    file.dispatchEvent(new Event('change',{bubbles:true}));
    if (moment) {
      moment.value = previous;
      moment.dispatchEvent(new Event('input',{bubbles:true}));
    }
    resolver.hidden = true;
    lockDesk(false);
    if (dialog.open) {
      group = 'all';
      if (findFile(note.file)) cue(note);
      else {focused = note.node.id; renderNotes(); highlightNote();}
    }
  }
  get('.rs-undo').addEventListener('click',endResolution);
  function openStudio(entry, trigger, pair = false) {
    if (dialog.open || placeholder) return;
    const piece = entry.closest('.delivery-card');
    const panel = entry.closest('[data-delivery-review]');
    if (!panel || !piece) return;
    files = [...panel.querySelectorAll('[data-rs-id]')].map(node => ({
      id:node.dataset.rsId, family:node.closest('.rs-entry'), number:node.dataset.number,
      kind:node.dataset.kind, name:node.dataset.name, source:node.dataset.source
    }));
    const first = files.find(f => f.family === entry);
    if (!first) return;
    notes = [...panel.querySelectorAll('[data-rs-comment]')].map(node => ({
      node, author:node.querySelector('.split strong').textContent, when:node.querySelector('time').textContent,
      body:node.querySelector('p.prewrap').textContent, label:node.querySelector(':scope > small')?.textContent,
      state:node.dataset.rsComment, ...node.dataset
    }));
    form = panel.querySelector('[data-moment-form]');
    decision = piece.querySelector('.delivery-decision');
    opener = trigger;
    destination = null;
    focused = '';
    comment.hidden = !form;
    get('.rs-decision').hidden = !decision;
    get('.rs-actions').hidden = !decision && !form;
    for (const item of document.querySelectorAll('[data-request-detail] video')) item.pause();
    primary.replaceChildren(...files.map(file => new Option(
      (file.family !== entry ? file.name + ' · ' : '') + (window.matchMedia('(max-width:390px)').matches ? 'V' + file.number : version(file)) +
      (file.family.closest('.delivery-asset').id === 'studio-' + file.id ? ' · Actual' : ''),file.id)));
    group = 'all';
    focusMode(false);
    showFile(first, pair ? files.find(f => f.family === entry && f.kind === first.kind && f !== first) : null);
    dialog.showModal();
    get('.rs-layout').scrollTop = 0;
  }
  primary.addEventListener('change', () => {
    const file = findFile(primary.value);
    const peer = other && current.family === file.family && current.kind === file.kind ? (file === other ? current : other) : null;
    focused = '';
    showFile(file, peer, file.family === current.family ? fileTime() : 0);
  });
  reference.addEventListener('change', () => showFile(current, findFile(reference.value), fileTime()));
  compare.addEventListener('click', () => showFile(current, other ? null : findFile(reference.value), fileTime()));
  comment.addEventListener('click', () => writing(true));
  get('.rs-back').addEventListener('click', () => writing(false));
  get('.rs-close').addEventListener('click', () => dialog.close());
  get('.rs-expand').addEventListener('click', () => focusMode(!dialog.classList.contains('rs-wide')));
  get('.rs-decision').addEventListener('click', () => goTo(decision));
  dialog.addEventListener('close', () => {
    if (resolving) endResolution();
    if (placeholder) writing(false);
    releaseMedia();
    const target = destination || opener;
    if (location.hash === '#' + opener.closest('.delivery-asset').id || queueLink && location.hash.startsWith('#comment-')) {
      history.replaceState(history.state,'',location.pathname + location.search + '#' + opener.closest('.delivery-card').id);
    }
    if (destination) {
      for (let node=target; node; node=node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
      target.tabIndex = -1;
    }
    target.focus({preventScroll:true});
    target.scrollIntoView({block:destination ? 'center' : 'nearest'});
  });
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || !isVideo() || !media?.readyState ||
        event.target.closest('select,textarea,input,video,form')) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    pause();
    media.currentTime = Math.max(0, Math.min(media.duration, fileTime() + (event.key === 'ArrowLeft' ? -1 : 1)));
  });
  window.addEventListener('pagehide', () => { if (dialog.open) pause(); });
  document.addEventListener('visibilitychange', () => { if (dialog.open && document.hidden) pause(); });
  for (const entry of entries) {
    entry.hidden = false;
    entry.querySelector('[data-rs-open]').addEventListener('click', e => openStudio(entry, e.currentTarget));
    entry.querySelector('[data-rs-pair]')?.addEventListener('click', e => openStudio(entry, e.currentTarget, true));
  }
  function openLink() {
    if (dialog.open || document.querySelector('[data-detail-error]')) return;
    if (queueLink && location.hash.startsWith('#comment-')) {
      const node = document.getElementById(location.hash.slice(1));
      if (!node?.matches('li[data-rs-comment]') || node.dataset.rsComment === 'note') return;
      const panel = node.closest('[data-delivery-review]');
      const visuals = [...panel.querySelectorAll('[data-rs-id]')];
      const item = [node.dataset.fixed, node.dataset.file, node.dataset.proposal]
        .map(id => visuals.find(el => el.dataset.rsId === id)).find(Boolean);
      const entry = item?.closest('.rs-entry');
      if (!entry) return;
      openStudio(entry, entry.querySelector('[data-rs-open]'));
      const note = notes.find(n => n.node === node);
      if (!note) return;
      if (canVerify(note)) beginResolution(note);
      else if (findFile(note.fixed) || findFile(note.file)) cue(note, Boolean(findFile(note.fixed)));
      else {
        focused = node.id;
        showFile(findFile(item.dataset.rsId));
        highlightNote();
      }
      return;
    }
    if (!location.hash.startsWith('#studio-')) return;
    const entry = document.getElementById(location.hash.slice(1))?.querySelector('.rs-entry');
    if (entry) openStudio(entry, entry.querySelector('[data-rs-open]'));
  }
  window.addEventListener('hashchange', openLink);
  openLink();
})();
