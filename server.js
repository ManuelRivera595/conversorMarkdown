/**
 * SERVIDOR PRINCIPAL - Node.js & Express
 * Este archivo gestiona la base de datos local JSON (CRUD)
 * y la conversión de archivos PDF a texto Markdown.
 */

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const fs = require('fs');
const path = require('path');

const app = express();
// Puerto de escucha de la aplicación (por defecto 3000)
const PORT = process.env.PORT || 3000;

// MIDDLEWARES
// Permite solicitudes CORS desde otros dominios
app.use(cors());
// Habilita la lectura de payloads JSON en solicitudes POST/PUT
app.use(express.json());
// Sirve la carpeta "public" con los archivos estáticos frontend (HTML, CSS, JS)
app.use(express.static(path.join(__dirname, 'public')));

// CONFIGURACIÓN DE MULTER
// Se usa almacenamiento en memoria (buffer) para procesar los PDFs sin guardarlos en disco
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // Límite de tamaño de archivo: 10MB
});

// PERSISTENCIA DE DATOS
// Directorio y ruta de la base de datos JSON local
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'documents.json');

// Asegura que existan el directorio "data" y el archivo "documents.json" en el inicio
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Si la base de datos no existe, se inicializa con documentos de plantilla explicativos
if (!fs.existsSync(DB_FILE)) {
  const initialDocs = [
    {
      id: "1",
      title: "Bienvenido a Markdown Studio",
      content: "# Bienvenido a tu editor Markdown\n\nEste es un editor interactivo con capacidades **CRUD** y conversión de **PDF**.\n\n### Características:\n1. **Crea** nuevos documentos haciendo clic en el botón '+' en el lateral.\n2. **Lee y Edita** el contenido en tiempo real en la columna del editor visual.\n3. **Visualiza** el código Markdown generado instantáneamente en el panel derecho.\n4. **Carga PDFs** para extraer su contenido de texto y convertirlo en Markdown.\n5. **Borra** documentos obsoletos.\n\n```javascript\n// Ejemplo de código JavaScript en Markdown\nconsole.log(\"¡Disfruta escribiendo en Markdown!\");\n```\n\n| Elemento | Estado | Notas |\n| :--- | :--- | :--- |\n| CRUD | Listo | Completo |\n| Conversor PDF | Listo | Servidor Node |\n| Diseño | Increíble | Glassmorphism |\n",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: "2",
      title: "Sintaxis de Ejemplo",
      content: "# Guía rápida de sintaxis\n\nAquí tienes un ejemplo de formatos comunes:\n\n*Texto en cursiva* y **texto en negrita**.\n\n### Listas Ordenadas y no Ordenadas\n- Elemento A\n- Elemento B\n  - Subelemento B1\n\n1. Primero\n2. Segundo\n3. Tercero\n\n### Citas\n> \"El software se alimenta de café, código y buenas intenciones.\"\n\n### Enlaces e Imágenes\n[Visita Google](https://www.google.com) o inserta imágenes.\n\n--- \n*¡Prueba a importar un PDF para ver cómo el texto se carga aquí automáticamente!*",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ];
  fs.writeFileSync(DB_FILE, JSON.stringify(initialDocs, null, 2), 'utf8');
}

// LECTURA DE BD: Lee los documentos del archivo JSON
function getDocuments() {
  try {
    const data = fs.readFileSync(DB_FILE, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error("Error leyendo la base de datos:", error);
    return [];
  }
}

// ESCRITURA EN BD: Guarda los cambios en el archivo JSON
function saveDocuments(docs) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(docs, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error("Error escribiendo en la base de datos:", error);
    return false;
  }
}

// ================= API ENDPOINTS (CRUD) =================

// GET: Lista todos los documentos disponibles (solo metadatos para optimizar rendimiento)
app.get('/api/documents', (req, res) => {
  const docs = getDocuments();
  const list = docs.map(d => ({
    id: d.id,
    title: d.title || 'Sin Título',
    createdAt: d.createdAt,
    updatedAt: d.updatedAt
  })).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)); // Ordenados por fecha de modificación descendente
  
  res.json(list);
});

// GET: Obtiene la información completa (incluido contenido) de un único documento por su ID
app.get('/api/documents/:id', (req, res) => {
  const docs = getDocuments();
  const doc = docs.find(d => d.id === req.params.id);
  if (!doc) {
    return res.status(404).json({ error: "Documento no encontrado" });
  }
  res.json(doc);
});

// POST: Crea un nuevo documento vacío con valores predeterminados
app.post('/api/documents', (req, res) => {
  const docs = getDocuments();
  const newDoc = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
    title: req.body.title || 'Nuevo Documento',
    content: req.body.content || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  
  docs.push(newDoc);
  saveDocuments(docs);
  res.status(201).json(newDoc);
});

// PUT: Modifica el título y/o el contenido de un documento existente
app.put('/api/documents/:id', (req, res) => {
  const docs = getDocuments();
  const index = docs.findIndex(d => d.id === req.params.id);
  
  if (index === -1) {
    return res.status(404).json({ error: "Documento no encontrado" });
  }
  
  docs[index] = {
    ...docs[index],
    title: req.body.title !== undefined ? req.body.title : docs[index].title,
    content: req.body.content !== undefined ? req.body.content : docs[index].content,
    updatedAt: new Date().toISOString()
  };
  
  saveDocuments(docs);
  res.json(docs[index]);
});

// DELETE: Elimina de forma permanente un documento de la base de datos
app.delete('/api/documents/:id', (req, res) => {
  const docs = getDocuments();
  const filtered = docs.filter(d => d.id !== req.params.id);
  
  if (docs.length === filtered.length) {
    return res.status(404).json({ error: "Documento no encontrado" });
  }
  
  saveDocuments(filtered);
  res.json({ message: "Documento eliminado con éxito" });
});

// POST: Carga de archivo PDF y conversión a Markdown
app.post('/api/upload-pdf', upload.single('pdf'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No se proporcionó ningún archivo PDF" });
  }
  
  // Validación de tipo de archivo flexible: MimeType de PDF o extensión del nombre de archivo
  const isPdf = req.file.mimetype === 'application/pdf' || 
                (req.file.originalname && req.file.originalname.toLowerCase().endsWith('.pdf'));

  if (!isPdf) {
    return res.status(400).json({ error: "El archivo cargado no es un PDF válido" });
  }

  try {
    const dataBuffer = req.file.buffer;
    // Parsea el binario del PDF para extraer las cadenas de texto crudas
    const parsedData = await pdfParse(dataBuffer);
    
    let text = parsedData.text;
    text = text.replace(/\r\n/g, '\n');
    
    // HEURÍSTICA DE CONVERSIÓN SIMPLE A MARKDOWN
    // Analiza las líneas de texto del PDF y les da formato markdown básico
    let lines = text.split('\n');
    let markdownLines = [];
    
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i].trim();
      if (!line) {
        // Mantiene una sola línea en blanco para separar párrafos
        if (markdownLines[markdownLines.length - 1] !== '') {
          markdownLines.push('');
        }
        continue;
      }
      
      // Si la línea es corta y está en mayúsculas o empieza con números, se asume como encabezado
      if (line.length < 60 && (/^[A-Z0-9\s\-\.\,\:]+$/.test(line) || /^\d+\.\s+[A-Za-z]/.test(line))) {
        markdownLines.push(`## ${line}`);
      } else {
        markdownLines.push(line);
      }
    }
    
    const markdownResult = markdownLines.join('\n');
    
    // Retorna el texto estructurado como Markdown junto a metadatos informativos del PDF
    res.json({
      text: markdownResult,
      metadata: {
        pages: parsedData.numpages,
        info: parsedData.info
      }
    });
  } catch (error) {
    console.error("Error al procesar el PDF:", error);
    res.status(500).json({ error: "Error al procesar el archivo PDF: " + error.message });
  }
});

// Captura cualquier otra ruta GET y sirve index.html (Habilita el comportamiento SPA en refrescos)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// INICIO DEL SERVIDOR
app.listen(PORT, () => {
  console.log(`Servidor ejecutándose en http://localhost:${PORT}`);
});
