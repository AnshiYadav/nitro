# File Parser CRUD API with Progress Tracking

A comprehensive backend solution for uploading, parsing, and managing files with real-time progress tracking for large uploads.

## Features

- **File Upload**: Support for multiple file types with progress tracking
- **CRUD Operations**: Create, read, update, and delete files through REST API
- **File Parsing**: Automatic parsing of CSV, JSON, and text files
- **Real-time Progress**: Server-Sent Events (SSE) for live progress updates
- **Web Interface**: Built-in UI for testing and demonstration
- **RESTful API**: Clean and consistent API design

## Installation

1. Clone or download the project files
2. Install dependencies:
```bash
npm install express multer uuid csv-parser
```
3. Run the server:
```bash
node file-parser-api.js
```
4. Open your browser to `http://localhost:3000`

## API Endpoints

### File Operations
- `POST /api/files/upload` - Upload a file with progress tracking
- `GET /api/files` - Get list of all uploaded files
- `GET /api/files/:id` - Get details of a specific file
- `GET /api/files/:id/content` - Download a file
- `PUT /api/files/:id` - Update file metadata
- `DELETE /api/files/:id` - Delete a file

### Progress Tracking
- `GET /api/progress/:uploadId` - Get current upload progress
- `GET /api/progress/:uploadId/events` - SSE endpoint for real-time progress updates

## Usage Examples

### Upload a File with Progress Tracking

```javascript
// Using fetch API
const formData = new FormData();
formData.append('file', fileInput.files[0]);

const response = await fetch('/api/files/upload', {
  method: 'POST',
  body: formData
});

const data = await response.json();
const uploadId = data.uploadId;

// Listen for progress updates
const eventSource = new EventSource(`/api/progress/${uploadId}/events`);
eventSource.onmessage = (event) => {
  const progress = JSON.parse(event.data);
  console.log(`Progress: ${progress.percentage}%`);
};
```

### Get All Files

```javascript
const response = await fetch('/api/files');
const files = await response.json();
console.log(files);
```

### Download a File

```javascript
// Using the browser
window.location.href = `/api/files/${fileId}/content?download=true`;

// Programmatically
const response = await fetch(`/api/files/${fileId}/content`);
const blob = await response.blob();
// Process the blob as needed
```

## File Parsing Support

The API automatically parses uploaded files based on their type:

- **CSV Files**: Parsed into JSON objects with column headers as keys
- **JSON Files**: Parsed directly into JavaScript objects
- **Text Files**: Content is stored as a text field
- **Other Files**: Stored without parsing but available for download

## Architecture

The implementation uses:
- **Express.js** - Web server framework
- **Multer** - File upload handling
- **In-memory storage** - For demo purposes (replace with database in production)
- **Server-Sent Events** - For real-time progress updates
- **Stream processing** - For efficient handling of large files

## Production Considerations

For production deployment, consider:

1. **Database Integration**: Replace in-memory storage with a proper database (MongoDB, PostgreSQL)
2. **File Storage**: Use cloud storage (S3, Azure Blob Storage) instead of local filesystem
3. **Authentication**: Add JWT or OAuth authentication
4. **Rate Limiting**: Implement limits to prevent abuse
5. **Validation**: Add more robust file type and size validation
6. **Error Handling**: Enhance error reporting and logging
7. **Cluster Mode**: Run multiple instances for better performance

## Limitations

- In-memory storage means data is lost on server restart
- File parsing is limited to CSV, JSON, and text files
- No authentication or authorization mechanisms
- Limited error handling for edge cases

## Extending the API

To add support for additional file types:

```javascript
// Add to the parseFile function
else if (mimeType === 'application/xml' || filePath.endsWith('.xml')) {
  // Implement XML parsing logic
}
```

To add database persistence, replace the `files` Map with database calls.

## License

This project is provided as-is for educational and demonstration purposes.
