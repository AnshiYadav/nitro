const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const csv = require('csv-parser');
const EventEmitter = require('events');

// Create Express app
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static('public'));

// In-memory storage for demo purposes (use a database in production)
const files = new Map();
const uploadProgress = new Map();
const progressEmitter = new EventEmitter();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = 'uploads';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir);
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024 // 100MB limit
  }
});

// Middleware to track upload progress
const trackUploadProgress = (req, res, next) => {
  const uploadId = uuidv4();
  req.uploadId = uploadId;
  
  const fileSize = parseInt(req.headers['content-length']);
  let uploadedSize = 0;
  
  uploadProgress.set(uploadId, {
    uploadId,
    totalSize: fileSize,
    uploadedSize: 0,
    percentage: 0,
    status: 'uploading'
  });
  
  req.on('data', (chunk) => {
    uploadedSize += chunk.length;
    const percentage = Math.round((uploadedSize / fileSize) * 100);
    
    const progress = uploadProgress.get(uploadId);
    progress.uploadedSize = uploadedSize;
    progress.percentage = percentage;
    
    // Emit progress event for real-time updates
    progressEmitter.emit('progress', uploadId, progress);
  });
  
  req.on('end', () => {
    const progress = uploadProgress.get(uploadId);
    progress.status = 'uploaded';
    progressEmitter.emit('progress', uploadId, progress);
  });
  
  next();
};

// Parse file based on its type
const parseFile = async (filePath, mimeType, fileId) => {
  const results = [];
  
  try {
    if (mimeType === 'text/csv' || filePath.endsWith('.csv')) {
      await new Promise((resolve, reject) => {
        fs.createReadStream(filePath)
          .pipe(csv())
          .on('data', (data) => results.push(data))
          .on('end', resolve)
          .on('error', reject);
      });
    } else if (mimeType === 'application/json' || filePath.endsWith('.json')) {
      const data = fs.readFileSync(filePath, 'utf8');
      results.push(...JSON.parse(data));
    } else if (filePath.endsWith('.txt')) {
      const data = fs.readFileSync(filePath, 'utf8');
      results.push({ content: data });
    }
    
    // Update file with parsed data
    const file = files.get(fileId);
    if (file) {
      file.parsedData = results;
      file.status = 'processed';
      file.updatedAt = new Date();
    }
    
    // Update progress
    const progress = uploadProgress.get(file.uploadId);
    if (progress) {
      progress.status = 'processed';
      progress.percentage = 100;
      progressEmitter.emit('progress', file.uploadId, progress);
    }
    
    return results;
  } catch (error) {
    // Update file status to failed
    const file = files.get(fileId);
    if (file) {
      file.status = 'failed';
      file.error = error.message;
      file.updatedAt = new Date();
    }
    
    // Update progress
    const progress = uploadProgress.get(file.uploadId);
    if (progress) {
      progress.status = 'failed';
      progress.error = error.message;
      progressEmitter.emit('progress', file.uploadId, progress);
    }
    
    throw error;
  }
};

// Routes

// Upload file with progress tracking
app.post('/api/files/upload', trackUploadProgress, upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const fileId = uuidv4();
    const file = {
      id: fileId,
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      path: req.file.path,
      uploadId: req.uploadId,
      status: 'uploaded',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    files.set(fileId, file);
    
    // Start processing the file in the background
    setTimeout(() => {
      parseFile(file.path, file.mimeType, fileId)
        .catch(err => console.error('File processing error:', err));
    }, 100);

    res.json({
      fileId,
      uploadId: req.uploadId,
      message: 'File uploaded successfully'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get all files
app.get('/api/files', (req, res) => {
  try {
    const fileList = Array.from(files.values()).map(file => ({
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      status: file.status,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt
    }));
    
    res.json(fileList);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get a specific file
app.get('/api/files/:id', (req, res) => {
  try {
    const file = files.get(req.params.id);
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }
    
    res.json({
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      status: file.status,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt,
      parsedData: file.parsedData || null,
      error: file.error || null
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get file content (download)
app.get('/api/files/:id/content', (req, res) => {
  try {
    const file = files.get(req.params.id);
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }
    
    if (!fs.existsSync(file.path)) {
      return res.status(404).json({ error: 'File content not found' });
    }
    
    res.download(file.path, file.originalName);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update file metadata
app.put('/api/files/:id', (req, res) => {
  try {
    const file = files.get(req.params.id);
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }
    
    // Update allowed fields
    if (req.body.originalName) {
      file.originalName = req.body.originalName;
    }
    
    file.updatedAt = new Date();
    
    res.json({
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      status: file.status,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete a file
app.delete('/api/files/:id', (req, res) => {
  try {
    const file = files.get(req.params.id);
    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }
    
    // Delete the physical file
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }
    
    // Remove from memory
    files.delete(req.params.id);
    
    // Remove progress tracking if exists
    if (file.uploadId && uploadProgress.has(file.uploadId)) {
      uploadProgress.delete(file.uploadId);
    }
    
    res.json({ message: 'File deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get upload progress
app.get('/api/progress/:uploadId', (req, res) => {
  try {
    const progress = uploadProgress.get(req.params.uploadId);
    if (!progress) {
      return res.status(404).json({ error: 'Progress not found' });
    }
    
    res.json(progress);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Server-Sent Events for real-time progress updates
app.get('/api/progress/:uploadId/events', (req, res) => {
  const { uploadId } = req.params;
  
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  
  // Send initial progress if available
  const progress = uploadProgress.get(uploadId);
  if (progress) {
    res.write(`data: ${JSON.stringify(progress)}\n\n`);
  }
  
  // Listen for progress updates
  const onProgress = (id, progressData) => {
    if (id === uploadId) {
      res.write(`data: ${JSON.stringify(progressData)}\n\n`);
    }
  };
  
  progressEmitter.on('progress', onProgress);
  
  // Clean up on connection close
  req.on('close', () => {
    progressEmitter.off('progress', onProgress);
    res.end();
  });
});

// Serve a simple frontend for testing
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>File Parser API</title>
      <style>
        body { font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
        .section { margin-bottom: 30px; border: 1px solid #ddd; padding: 15px; border-radius: 5px; }
        .progress { height: 20px; background: #f0f0f0; border-radius: 10px; margin: 10px 0; }
        .progress-bar { height: 100%; background: #4caf50; border-radius: 10px; width: 0%; transition: width 0.3s; }
      </style>
    </head>
    <body>
      <h1>File Parser API with Progress Tracking</h1>
      
      <div class="section">
        <h2>Upload File</h2>
        <input type="file" id="fileInput">
        <button onclick="uploadFile()">Upload</button>
        <div id="uploadProgress" class="progress" style="display: none;">
          <div id="progressBar" class="progress-bar"></div>
        </div>
        <div id="uploadStatus"></div>
      </div>
      
      <div class="section">
        <h2>File List</h2>
        <button onclick="loadFiles()">Refresh Files</button>
        <div id="fileList"></div>
      </div>
      
      <script>
        let currentUploadId = null;
        
        async function uploadFile() {
          const fileInput = document.getElementById('fileInput');
          const file = fileInput.files[0];
          
          if (!file) {
            alert('Please select a file');
            return;
          }
          
          const formData = new FormData();
          formData.append('file', file);
          
          const progressDiv = document.getElementById('uploadProgress');
          const progressBar = document.getElementById('progressBar');
          const statusDiv = document.getElementById('uploadStatus');
          
          progressDiv.style.display = 'block';
          progressBar.style.width = '0%';
          statusDiv.textContent = 'Starting upload...';
          
          try {
            const response = await fetch('/api/files/upload', {
              method: 'POST',
              body: formData
            });
            
            const data = await response.json();
            currentUploadId = data.uploadId;
            
            // Listen for progress updates
            const eventSource = new EventSource('/api/progress/' + data.uploadId + '/events');
            
            eventSource.onmessage = function(event) {
              const progress = JSON.parse(event.data);
              progressBar.style.width = progress.percentage + '%';
              statusDiv.textContent = 'Status: ' + progress.status + ' - ' + progress.percentage + '%';
              
              if (progress.status === 'processed' || progress.status === 'failed') {
                eventSource.close();
                if (progress.status === 'processed') {
                  statusDiv.textContent = 'Upload and processing complete!';
                  loadFiles(); // Refresh file list
                } else {
                  statusDiv.textContent = 'Error: ' + (progress.error || 'Processing failed');
                }
              }
            };
            
            eventSource.onerror = function() {
              eventSource.close();
              statusDiv.textContent = 'Progress updates disconnected';
            };
            
          } catch (error) {
            console.error('Upload error:', error);
            statusDiv.textContent = 'Upload failed: ' + error.message;
          }
        }
        
        async function loadFiles() {
          try {
            const response = await fetch('/api/files');
            const files = await response.json();
            
            const fileListDiv = document.getElementById('fileList');
            fileListDiv.innerHTML = '';
            
            if (files.length === 0) {
              fileListDiv.innerHTML = '<p>No files uploaded yet.</p>';
              return;
            }
            
            const table = document.createElement('table');
            table.style.width = '100%';
            table.border = '1';
            
            // Table header
            const headerRow = document.createElement('tr');
            ['Name', 'Type', 'Size', 'Status', 'Uploaded', 'Actions'].forEach(text => {
              const th = document.createElement('th');
              th.textContent = text;
              headerRow.appendChild(th);
            });
            table.appendChild(headerRow);
            
            // Table rows
            files.forEach(file => {
              const row = document.createElement('tr');
              
              // File name
              const nameCell = document.createElement('td');
              nameCell.textContent = file.originalName;
              row.appendChild(nameCell);
              
              // File type
              const typeCell = document.createElement('td');
              typeCell.textContent = file.mimeType;
              row.appendChild(typeCell);
              
              // File size
              const sizeCell = document.createElement('td');
              sizeCell.textContent = formatFileSize(file.size);
              row.appendChild(sizeCell);
              
              // Status
              const statusCell = document.createElement('td');
              statusCell.textContent = file.status;
              row.appendChild(statusCell);
              
              // Upload date
              const dateCell = document.createElement('td');
              dateCell.textContent = new Date(file.createdAt).toLocaleString();
              row.appendChild(dateCell);
              
              // Actions
              const actionsCell = document.createElement('td');
              
              const viewBtn = document.createElement('button');
              viewBtn.textContent = 'View';
              viewBtn.onclick = () => viewFile(file.id);
              actionsCell.appendChild(viewBtn);
              
              const downloadBtn = document.createElement('button');
              downloadBtn.textContent = 'Download';
              downloadBtn.onclick = () => downloadFile(file.id, file.originalName);
              actionsCell.appendChild(downloadBtn);
              
              const deleteBtn = document.createElement('button');
              deleteBtn.textContent = 'Delete';
              deleteBtn.onclick = () => deleteFile(file.id);
              actionsCell.appendChild(deleteBtn);
              
              row.appendChild(actionsCell);
              
              table.appendChild(row);
            });
            
            fileListDiv.appendChild(table);
          } catch (error) {
            console.error('Error loading files:', error);
          }
        }
        
        function formatFileSize(bytes) {
          if (bytes < 1024) return bytes + ' B';
          if (bytes < 1048576) return (bytes / 1024).toFixed(2) + ' KB';
          return (bytes / 1048576).toFixed(2) + ' MB';
        }
        
        async function viewFile(fileId) {
          try {
            const response = await fetch('/api/files/' + fileId);
            const file = await response.json();
            alert('File details: ' + JSON.stringify(file, null, 2));
          } catch (error) {
            console.error('Error viewing file:', error);
          }
        }
        
        function downloadFile(fileId, fileName) {
          window.location.href = '/api/files/' + fileId + '/content?download=true';
        }
        
        async function deleteFile(fileId) {
          if (!confirm('Are you sure you want to delete this file?')) return;
          
          try {
            const response = await fetch('/api/files/' + fileId, {
              method: 'DELETE'
            });
            
            if (response.ok) {
              alert('File deleted successfully');
              loadFiles(); // Refresh file list
            } else {
              const error = await response.json();
              alert('Error deleting file: ' + error.error);
            }
          } catch (error) {
            console.error('Error deleting file:', error);
          }
        }
        
        // Load files on page load
        window.onload = loadFiles;
      </script>
    </body>
    </html>
  `);
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Visit http://localhost:${PORT} to test the API`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down server...');
  
  // Clean up uploads directory (optional)
  const uploadDir = 'uploads';
  if (fs.existsSync(uploadDir)) {
    fs.rmSync(uploadDir, { recursive: true });
  }
  
  process.exit(0);
});