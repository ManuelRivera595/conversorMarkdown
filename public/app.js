/**
 * LÓGICA DE CLIENTE (FRONTEND JS) - app.js
 * Coordina las interacciones del editor WYSIWYG, el conversor de PDF,
 * la sincronización a Markdown en tiempo real y la persistencia de datos (CRUD).
 */

// ESTADO GLOBAL DE LA APLICACIÓN
let state = {
    documents: [],       // Lista de metadatos de documentos cargados en el lateral
    currentDoc: null,    // Documento activo actualmente en el editor
    saveTimeout: null,   // Temporizador para el guardado automático (debouncing)
    isSaving: false      // Bandera de control de guardado en proceso
};

// REFERENCIAS DE ELEMENTOS DEL DOM
const docList = document.getElementById('doc-list');
const btnNew = document.getElementById('btn-new');
const searchInput = document.getElementById('search-input');
const docTitle = document.getElementById('doc-title');
const wysiwygEditor = document.getElementById('wysiwyg-editor');
const markdownPreview = document.getElementById('markdown-preview');
const saveStatus = document.getElementById('save-status');
const btnSave = document.getElementById('btn-save');
const btnDownload = document.getElementById('btn-download');
const btnDelete = document.getElementById('btn-delete');
const pdfFileInput = document.getElementById('pdf-file-input');
const btnPdfTrigger = document.getElementById('btn-pdf-trigger');
const btnInsertTable = document.getElementById('btn-insert-table');
const dropZone = document.getElementById('drop-zone');
const dragOverlay = document.getElementById('drag-overlay');
const toastContainer = document.getElementById('toast-container');

// Ventana Modal de Confirmación para eliminar
const deleteModal = document.getElementById('delete-modal');
const deleteDocName = document.getElementById('delete-doc-name');
const btnConfirmDelete = document.getElementById('btn-confirm-delete');
const btnCancelDelete = document.getElementById('btn-cancel-delete');

// URL Base del Endpoint del Servidor
const API_URL = '/api';

// --- INICIALIZACIÓN DE TURNDOWN (HTML a Markdown) ---
let turndownService;
if (typeof TurndownService !== 'undefined') {
    turndownService = new TurndownService({
        headingStyle: 'atx',      // Encabezados usando sintaxis '#'
        hr: '---',                // Líneas divisorias horizontales
        bullet: '-',              // Viñetas no ordenadas
        codeBlockStyle: 'fenced'  // Bloques de código delimitados con triple tilde backtick (```)
    });

    // Regla personalizada para parsear bloques de código estructurados (<pre>) a Markdown fenced
    turndownService.addRule('fencedCodeBlock', {
        filter: function (node) {
            return node.nodeName === 'PRE';
        },
        replacement: function (content, node) {
            const codeElement = node.querySelector('code');
            const code = codeElement ? codeElement.textContent : node.textContent;
            return '\n\n```\n' + code.trim() + '\n```\n\n';
        }
    });

    // Regla personalizada para convertir tablas HTML a formato GFM Markdown
    turndownService.addRule('tableConversion', {
        filter: 'table',
        replacement: function (content, node) {
            let markdown = '\n\n';
            const rows = node.rows;
            for (let i = 0; i < rows.length; i++) {
                let rowContent = '|';
                const cells = rows[i].cells;
                for (let j = 0; j < cells.length; j++) {
                    rowContent += ' ' + cells[j].textContent.trim().replace(/\n/g, ' ') + ' |';
                }
                markdown += rowContent + '\n';
                
                // Genera la barra de división del encabezado de la tabla (debajo de la fila index 0)
                if (i === 0) {
                    let separator = '|';
                    for (let j = 0; j < cells.length; j++) {
                        separator += ' :--- |';
                    }
                    markdown += separator + '\n';
                }
            }
            return markdown + '\n';
        }
    });
} else {
    console.error("La librería Turndown no está cargada en el cliente.");
}

// --- SISTEMA DE ALERTAS FLOTANTES (TOASTS) ---
function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let iconClass = 'fa-circle-info';
    if (type === 'success') iconClass = 'fa-circle-check';
    if (type === 'error') iconClass = 'fa-triangle-exclamation';
    
    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <div>${message}</div>
    `;
    
    toastContainer.appendChild(toast);
    
    // Transición de salida y destrucción del elemento DOM después de 3.5s
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// ================= CONTROLADORES DE PETICIONES API (CRUD) =================

// LECTURA (READ): Obtiene la lista lateral de documentos desde la API
async function fetchDocuments() {
    try {
        const res = await fetch(`${API_URL}/documents`);
        if (!res.ok) throw new Error("No se pudieron cargar los documentos");
        state.documents = await res.json();
        renderDocumentList();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// LECTURA (READ): Carga y renderiza en pantalla un documento por su ID
async function loadDocument(id) {
    try {
        const res = await fetch(`${API_URL}/documents/${id}`);
        if (!res.ok) throw new Error("No se pudo cargar el documento");
        
        state.currentDoc = await res.json();
        
        // Asigna el título
        docTitle.value = state.currentDoc.title;
        
        // Traduce el Markdown del servidor a HTML para renderizarlo dentro del WYSIWYG
        const html = marked.parse(state.currentDoc.content || '');
        wysiwygEditor.innerHTML = DOMPurify.sanitize(html);
        
        // Muestra el Markdown crudo en el visor de código derecho
        markdownPreview.textContent = state.currentDoc.content || '';
        
        // Cambia la clase visual activa en la barra lateral
        const items = document.querySelectorAll('.doc-item');
        items.forEach(item => {
            if (item.dataset.id === id) {
                item.classList.add('active');
            } else {
                item.classList.remove('active');
            }
        });
        
        updateSaveStatus('saved');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// CREACIÓN (CREATE): Crea una nueva nota plantilla en la base de datos
async function createDocument() {
    try {
        const res = await fetch(`${API_URL}/documents`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: 'Nuevo Documento',
                content: '# Nuevo Documento\n\nComienza a escribir aquí...'
            })
        });
        
        if (!res.ok) throw new Error("Error al crear el documento");
        
        const newDoc = await res.json();
        showToast('Documento creado', 'success');
        
        await fetchDocuments();
        await loadDocument(newDoc.id);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// ACTUALIZACIÓN (UPDATE): Guarda el estado actual en el backend
async function saveCurrentDocument(isAuto = false) {
    if (!state.currentDoc) return;
    
    updateSaveStatus('saving');
    state.isSaving = true;
    
    const updatedTitle = docTitle.value.trim() || 'Sin Título';
    const updatedContent = markdownPreview.textContent;
    
    try {
        const res = await fetch(`${API_URL}/documents/${state.currentDoc.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: updatedTitle,
                content: updatedContent
            })
        });
        
        if (!res.ok) throw new Error("Error al guardar");
        
        const savedDoc = await res.json();
        state.currentDoc = savedDoc;
        
        // Refresca la lista del lateral de forma silenciosa para evitar parpadeos visuales
        await refreshDocumentListSilently();
        
        updateSaveStatus('saved');
        if (!isAuto) {
            showToast('Documento guardado con éxito', 'success');
        }
    } catch (err) {
        updateSaveStatus('unsaved');
        showToast(err.message, 'error');
    } finally {
        state.isSaving = false;
    }
}

// ELIMINACIÓN (DELETE): Remueve permanentemente un documento
async function deleteDocument(id) {
    try {
        const res = await fetch(`${API_URL}/documents/${id}`, {
            method: 'DELETE'
        });
        
        if (!res.ok) throw new Error("No se pudo eliminar el documento");
        
        showToast('Documento eliminado', 'success');
        
        // Si borramos el documento que está actualmente abierto, limpia la interfaz
        if (state.currentDoc && state.currentDoc.id === id) {
            state.currentDoc = null;
            docTitle.value = '';
            wysiwygEditor.innerHTML = '';
            markdownPreview.textContent = '';
        }
        
        await fetchDocuments();
        
        // Carga la primera nota disponible si existe
        if (state.documents.length > 0) {
            loadDocument(state.documents[0].id);
        }
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// ================= RENDERIZADO Y BUSCADOR LATERAL =================

// Dibuja en la barra lateral los documentos correspondientes aplicando los filtros de búsqueda
function renderDocumentList() {
    const query = searchInput.value.toLowerCase();
    const filteredDocs = state.documents.filter(d => 
        d.title.toLowerCase().includes(query)
    );
    
    if (filteredDocs.length === 0) {
        docList.innerHTML = '<div class="empty-list-message">No se encontraron documentos</div>';
        return;
    }
    
    docList.innerHTML = filteredDocs.map(doc => {
        const date = new Date(doc.updatedAt).toLocaleDateString('es-ES', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        });
        
        const activeClass = (state.currentDoc && state.currentDoc.id === doc.id) ? 'active' : '';
        
        return `
            <div class="doc-item ${activeClass}" data-id="${doc.id}">
                <div class="doc-item-title">${escapeHTML(doc.title)}</div>
                <div class="doc-item-meta">
                    <i class="fa-regular fa-clock"></i> ${date}
                </div>
            </div>
        `;
    }).join('');
    
    // Registra escuchadores de eventos para abrir notas al hacer clic en un elemento
    document.querySelectorAll('.doc-item').forEach(item => {
        item.addEventListener('click', () => {
            const id = item.dataset.id;
            loadDocument(id);
        });
    });
}

// Actualiza los metadatos de documentos laterales en segundo plano sin interrumpir la UI
async function refreshDocumentListSilently() {
    try {
        const res = await fetch(`${API_URL}/documents`);
        if (res.ok) {
            state.documents = await res.json();
            renderDocumentList();
        }
    } catch (err) {
        console.error("El refresco silencioso falló", err);
    }
}

// ================= TRADUCCIÓN Y PREVISUALIZACIÓN DE CONTENIDO =================

// Lee el código HTML enriquecido, lo traduce a Markdown y lo coloca en el panel derecho de código
function updateMarkdownFromWysiwyg() {
    if (!state.currentDoc) return;
    
    const htmlContent = wysiwygEditor.innerHTML;
    let markdown = '';
    
    if (turndownService) {
        markdown = turndownService.turndown(htmlContent);
    }
    
    // Muestra el código traducido en tiempo real en la derecha
    markdownPreview.textContent = markdown;
    
    // Dispara el guardado automático
    triggerAutoSave();
}

// ================= FUNCIONES AUXILIARES =================

// Modifica la etiqueta de texto que describe el estado de guardado actual
function updateSaveStatus(status) {
    if (status === 'saving') {
        saveStatus.className = 'save-status saving';
        saveStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando...';
    } else if (status === 'saved') {
        saveStatus.className = 'save-status';
        saveStatus.innerHTML = '<i class="fa-solid fa-circle-check"></i> Guardado';
    } else if (status === 'unsaved') {
        saveStatus.className = 'save-status';
        saveStatus.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i> Cambios sin guardar';
    }
}

// Limpia strings de caracteres especiales HTML para evitar brechas de seguridad (XSS)
function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}

// Temporizador Debounce: Guarda los cambios después de 1.5s de inactividad de escritura
function triggerAutoSave() {
    updateSaveStatus('unsaved');
    
    if (state.saveTimeout) {
        clearTimeout(state.saveTimeout);
    }
    
    state.saveTimeout = setTimeout(() => {
        saveCurrentDocument(true);
    }, 1500);
}

// ================= UTILERÍAS DE SELECCIÓN Y EDICIÓN CURSOR =================

// Comprueba si la posición actual del cursor (rango de selección) se encuentra dentro de un contenedor
function isSelectionInside(container) {
    const sel = window.getSelection();
    if (sel.rangeCount > 0) {
        const node = sel.getRangeAt(0).startContainer;
        return container.contains(node);
    }
    return false;
}

// Inserta código HTML en la posición del cursor de la selección actual dentro del editor contenteditable
function insertHtmlAtSelection(html) {
    let sel, range;
    if (window.getSelection) {
        sel = window.getSelection();
        if (sel.getRangeAt && sel.rangeCount) {
            range = sel.getRangeAt(0);
            range.deleteContents(); // Borra el texto que esté seleccionado
            
            const el = document.createElement("div");
            el.innerHTML = html;
            const frag = document.createDocumentFragment();
            let node, lastNode;
            
            // Pasa los nodos parsed al fragmento
            while ((node = el.firstChild)) {
                lastNode = frag.appendChild(node);
            }
            range.insertNode(frag);
            
            // Re-posiciona el cursor parpadeando inmediatamente después del contenido insertado
            if (lastNode) {
                range = range.cloneRange();
                range.setStartAfter(lastNode);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
            }
        }
    }
}

// ================= CARGA Y CONVERSIÓN DE PDFS =================

// Envía el archivo PDF cargado al servidor y maneja la inserción de la respuesta HTML traducida
async function handlePdfFile(file) {
    if (!file) return;
    
    // Valida que el archivo sea un PDF basándose en tipo o extensión
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
        showToast('Por favor, selecciona solo archivos PDF', 'error');
        return;
    }
    
    showToast('Procesando PDF...', 'info');
    
    // Guarda la selección antes de iniciar la solicitud asíncrona de subida
    let savedRange = null;
    if (isSelectionInside(wysiwygEditor)) {
        const sel = window.getSelection();
        if (sel.rangeCount > 0) {
            savedRange = sel.getRangeAt(0).cloneRange();
        }
    }
    
    const formData = new FormData();
    formData.append('pdf', file);
    
    try {
        const res = await fetch(`${API_URL}/upload-pdf`, {
            method: 'POST',
            body: formData
        });
        
        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || 'Error al procesar el archivo PDF');
        }
        
        const data = await res.json();
        
        // Traduce el Markdown del PDF en HTML enriquecido
        const html = marked.parse(data.text);
        const cleanHtml = DOMPurify.sanitize(html);
        
        // Enfoca el editor y recupera la selección original o crea una nueva al final
        wysiwygEditor.focus();
        const sel = window.getSelection();
        sel.removeAllRanges();
        
        if (savedRange) {
            sel.addRange(savedRange);
        } else {
            // Si el cursor estaba fuera, lo mueve por defecto al final del editor
            const range = document.createRange();
            range.selectNodeContents(wysiwygEditor);
            range.collapse(false);
            sel.addRange(range);
        }
        
        // Inserta el contenido visualizado, cerrando con un bloque de párrafo listo para continuar escribiendo
        const pdfHeading = `<br><hr><h3>📄 Importado desde PDF (${escapeHTML(file.name)})</h3><br>`;
        insertHtmlAtSelection(pdfHeading + cleanHtml + '<p><br></p>');
        
        // Sincroniza al visualizador y guarda
        updateMarkdownFromWysiwyg();
        showToast('PDF importado con éxito', 'success');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// ================= REGISTRO DE ESCUCHADORES DE EVENTOS (LISTENERS) =================

// Crear nueva nota
btnNew.addEventListener('click', createDocument);

// Guardado manual
btnSave.addEventListener('click', () => {
    saveCurrentDocument(false);
});

// Botón de eliminar (despliega diálogo modal)
btnDelete.addEventListener('click', () => {
    if (!state.currentDoc) return;
    deleteDocName.textContent = state.currentDoc.title;
    deleteModal.classList.add('active');
});

// Modal: Cancelar eliminación
btnCancelDelete.addEventListener('click', () => {
    deleteModal.classList.remove('active');
});

// Modal: Confirmar eliminación
btnConfirmDelete.addEventListener('click', () => {
    deleteModal.classList.remove('active');
    if (state.currentDoc) {
        deleteDocument(state.currentDoc.id);
    }
});

// Editor: Escucha la entrada de texto/cambios y actualiza la sincronización
wysiwygEditor.addEventListener('input', updateMarkdownFromWysiwyg);

// Editor: Permite salir de bloques vacíos (citas, tablas, listas) haciendo clic en el fondo del lienzo
wysiwygEditor.addEventListener('click', (e) => {
    if (e.target === wysiwygEditor) {
        const lastChild = wysiwygEditor.lastElementChild;
        // Si el editor está vacío o el último elemento no es un párrafo vacío, agrega uno nuevo al final
        if (!lastChild || lastChild.tagName !== 'P' || (lastChild.innerHTML !== '<br>' && lastChild.innerHTML !== '')) {
            const p = document.createElement('p');
            p.innerHTML = '<br>';
            wysiwygEditor.appendChild(p);
            
            const range = document.createRange();
            range.selectNodeContents(p);
            range.collapse(false);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        } else {
            // Si ya hay un párrafo vacío, mueve el cursor parpadeando allí
            const range = document.createRange();
            range.selectNodeContents(lastChild);
            range.collapse(false);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
        updateMarkdownFromWysiwyg();
    }
});

// Título: Sincroniza cambios en el título
docTitle.addEventListener('input', () => {
    triggerAutoSave();
});

// Buscador: Filtra dinámicamente la lista de documentos en el lateral
searchInput.addEventListener('input', renderDocumentList);

// Selector de PDF: Evento disparado al cargar un archivo por el diálogo
pdfFileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        handlePdfFile(e.target.files[0]);
        // Resetea el valor del elemento para permitir seleccionar el mismo archivo consecutivamente
        pdfFileInput.value = '';
    }
});

// Botón "Importar PDF": Dispara el explorador de archivos oculto
if (btnPdfTrigger) {
    btnPdfTrigger.addEventListener('click', () => {
        pdfFileInput.click();
    });
}

// Descargar documento: Genera la descarga en navegador del archivo .md
btnDownload.addEventListener('click', () => {
    if (!state.currentDoc) return;
    
    const markdownContent = markdownPreview.textContent;
    const blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.currentDoc.title.replace(/\s+/g, '_').toLowerCase()}.md`;
    document.body.appendChild(a);
    a.click();
    
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Descarga iniciada', 'success');
});

// Arrastrar archivo: Activa la visualización de la capa flotante "drag overlay"
['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragOverlay.classList.add('active');
    }, false);
});

// Salir del arrastre: Oculta la capa visual "drag overlay"
dropZone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragOverlay.classList.remove('active');
});

// Soltar archivo (Drop): Procesa y carga el archivo PDF soltado
dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragOverlay.classList.remove('active');
    
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0) {
        handlePdfFile(files[0]);
    }
});

// Barra de herramientas visuales (Toolbar): Ejecuta comandos nativos del navegador sin perder foco
document.querySelectorAll('.tb-btn').forEach(btn => {
    btn.addEventListener('mousedown', (e) => {
        e.preventDefault(); // Evita que el editor pierda la selección del cursor al hacer clic
        
        const command = btn.dataset.command;
        const value = btn.dataset.value || null;
        
        if (command) {
            document.execCommand(command, false, value);
            // Sincroniza inmediatamente al visor y autoguarda
            updateMarkdownFromWysiwyg();
        }
    });
});

// Botón "Insertar Tabla": Crea una tabla HTML interactiva con las dimensiones ingresadas por el usuario
if (btnInsertTable) {
    btnInsertTable.addEventListener('mousedown', (e) => {
        // Evita perder el foco actual en el editor
        e.preventDefault();
        
        // Solicita el número de filas y columnas con un diálogo prompt en español
        const cols = prompt("¿Cuántas columnas desea en la tabla?", "3");
        if (cols === null) return; // Si cancela, no hace nada
        const rows = prompt("¿Cuántas filas desea (incluyendo cabecera)?", "3");
        if (rows === null) return; // Si cancela, no hace nada
        
        const numCols = parseInt(cols, 10) || 3;
        const numRows = parseInt(rows, 10) || 3;
        
        // Si la selección actual no está en el editor, fuerza el cursor al final de este
        if (!isSelectionInside(wysiwygEditor)) {
            wysiwygEditor.focus();
            const range = document.createRange();
            range.selectNodeContents(wysiwygEditor);
            range.collapse(false);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
        
        // Construye el marcado HTML de la tabla estructurada
        let tableHtml = '<table><thead><tr>';
        for (let c = 0; c < numCols; c++) {
            tableHtml += `<th>Cabecera ${c + 1}</th>`;
        }
        tableHtml += '</tr></thead><tbody>';
        for (let r = 0; r < numRows - 1; r++) {
            tableHtml += '<tr>';
            for (let c = 0; c < numCols; c++) {
                tableHtml += '<td>Celda</td>';
            }
            tableHtml += '</tr>';
        }
        tableHtml += '</tbody></table><p><br></p>';
        
        // Inserta la tabla en el editor y actualiza la sincronización de Markdown
        insertHtmlAtSelection(tableHtml);
        updateMarkdownFromWysiwyg();
        showToast('Tabla insertada', 'success');
    });
}

// ================= INICIALIZACIÓN DE LA APLICACIÓN =================
async function init() {
    await fetchDocuments();
    
    // Si la base de datos tiene documentos carga el primero, si está vacía crea uno nuevo por defecto
    if (state.documents.length > 0) {
        await loadDocument(state.documents[0].id);
    } else {
        await createDocument();
    }
}

// Inicia el flujo de la aplicación
init();
