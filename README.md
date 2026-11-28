# 🧠 DocuMind V1

> An AI-powered document question-answering system built using **FastAPI, LangChain, FAISS, Gemini, and Python**.

DocuMind is a document-chat application that allows users to upload PDF documents and ask questions about their content using a Retrieval-Augmented Generation (RAG) pipeline.

The goal of V1 is to build a **simple, understandable, end-to-end RAG system** rather than an over-engineered production platform.

---

## 🚀 Features

### Document Processing

* Upload PDF documents
* Extract text from PDFs
* Split documents into smaller chunks
* Generate embeddings for document chunks
* Store embeddings in a FAISS-based vector store
* Assign a unique UUID to every uploaded document

### AI Question Answering

* Ask questions about an uploaded document
* Convert questions into embeddings
* Perform semantic similarity search
* Retrieve the most relevant document chunks
* Generate answers using Google Gemini
* Return source pages with the answer

### Conversation

* Create chat sessions for documents
* Maintain basic conversation history
* Support document-specific conversations

### Frontend

* HTML
* CSS
* JavaScript
* PDF upload and document selection
* Chat interface

---

# 🏗️ Architecture

```text
                         DocuMind V1

                            User
                              │
                              ▼
                     ┌─────────────────┐
                     │    Frontend     │
                     │ HTML/CSS/JS     │
                     └────────┬────────┘
                              │
                              ▼
                     ┌─────────────────┐
                     │    FastAPI      │
                     │     Backend     │
                     └────────┬────────┘
                              │
                ┌─────────────┴─────────────┐
                │                           │
                ▼                           ▼
        Document Processing            Chat Request
                │                           │
                ▼                           ▼
        Text Extraction              Question Embedding
                │                           │
                ▼                           ▼
            Chunking                    FAISS Search
                │                           │
                ▼                           ▼
           Embeddings                 Relevant Chunks
                │                           │
                ▼                           ▼
         FAISS / VectorStore          Gemini LLM
                │                           │
                └─────────────┬─────────────┘
                              ▼
                       Answer + Sources
```

---

# 🔄 RAG Pipeline

DocuMind V1 follows this basic RAG pipeline:

```text
PDF
 ↓
Text Extraction
 ↓
Chunking
 ↓
Embeddings
 ↓
FAISS / VectorStore
 ↓
User Question
 ↓
Question Embedding
 ↓
Similarity Search
 ↓
Top K Relevant Chunks
 ↓
Gemini
 ↓
Generated Answer
 ↓
Sources
```

---

# 📁 Project Structure

```text
DocuMind/
│
├── backend/
│   └── app/
│       │
│       ├── api/
│       │   ├── documents.py
│       │   └── chat.py
│       │
│       ├── services/
│       │   ├── document_processer.py
│       │   ├── embedding.py
│       │   ├── llm.py
│       │   ├── rag.py
│       │   └── session_store.py
│       │
│       ├── models/
│       │   └── session.py
│       │
│       └── main.py
│
└── frontend/
    ├── index.html
    ├── style.css
    └── app.js
```

> File names may vary slightly depending on the current implementation.

---

# 🧩 Core Components

## 1. FastAPI

FastAPI is used as the backend API framework.

It handles:

* PDF uploads
* Document processing requests
* Chat requests
* Chat session creation
* Communication between frontend and backend

---

## 2. Document Processing

When a PDF is uploaded:

```text
PDF
 ↓
Text Extraction
 ↓
Chunking
 ↓
Embedding Generation
 ↓
Vector Storage
```

The document receives a unique `document_id`.

Example:

```text
26f1e329-7a55-4411-b591-1ccd45a9db3c
```

The document ID is used to keep retrieval specific to the selected document.

---

## 3. Chunking

Large documents are divided into smaller pieces called **chunks**.

Instead of sending an entire PDF to the LLM, DocuMind retrieves only the relevant pieces.

This reduces unnecessary context and allows semantic search to work effectively.

---

## 4. Embeddings

Each document chunk is converted into a numerical vector called an **embedding**.

Conceptually:

```text
Document Chunk
      ↓
Embedding Model
      ↓
Vector
```

The user's question is also converted into an embedding.

DocuMind then compares the question vector with document vectors to find semantically similar content.

---

## 5. FAISS / VectorStore

FAISS is used for vector similarity search.

The basic process is:

```text
Question Vector
      ↓
FAISS
      ↓
Similar Document Chunks
```

In V1, the system retrieves a fixed number of top results using `top_k`.

For example:

```python
top_k = 5
```

means the system attempts to retrieve the five closest chunks.

---

# 🤖 Gemini Integration

After retrieving relevant chunks, DocuMind builds a prompt containing:

```text
Document Context
+
User Question
+
Current Date
```

The prompt is sent to Gemini.

Gemini then generates the final response.

The system prompt instructs the model to:

* Answer using document context
* Give the direct answer first
* Keep answers concise
* Avoid inventing information
* Handle `"Present"` using the current date
* Calculate overlapping experience correctly
* Avoid mentioning internal RAG implementation details

---

# 💬 Chat Sessions

DocuMind V1 includes a basic session system.

The flow is:

```text
User selects document
        ↓
Create chat session
        ↓
Receive session_id
        ↓
Ask question
        ↓
Retrieve session
        ↓
Read conversation history
        ↓
Run RAG
        ↓
Generate answer
```

Sessions allow the application to maintain basic conversation context.

---

# 📄 Sources

The RAG response also returns source information.

For retrieved chunks, DocuMind extracts the page number and returns unique source pages.

Example:

```json
{
  "answer": "The candidate worked as an ML Engineer.",
  "sources": [
    {
      "page": 3,
      "score": 0.87
    }
  ]
}
```

This allows the user to identify where the answer came from in the document.

---

# 🛠️ Technology Stack

| Component      | Technology                 |
| -------------- | -------------------------- |
| Language       | Python                     |
| Backend        | FastAPI                    |
| RAG Framework  | LangChain                  |
| LLM            | Google Gemini              |
| Vector Search  | FAISS / Custom VectorStore |
| Embeddings     | Embedding Service          |
| Frontend       | HTML, CSS, JavaScript      |
| Document Input | PDF                        |

---

# 🔐 Document Isolation

Every uploaded document receives its own `document_id`.

Retrieval uses this ID:

```python
results = vector_store.search(
    query_embedding=query_embedding,
    top_k=top_k,
    document_id=document_id
)
```

This ensures that a question for one selected document retrieves chunks belonging to that document.

---

# 📊 V1 Status

| Component             | Status |
| --------------------- | ------ |
| PDF Upload            | ✅      |
| UUID Document IDs     | ✅      |
| Text Extraction       | ✅      |
| Chunking              | ✅      |
| Embeddings            | ✅      |
| FAISS / VectorStore   | ✅      |
| Document Filtering    | ✅      |
| Gemini Integration    | ✅      |
| Basic RAG             | ✅      |
| Sources               | ✅      |
| Basic Sessions        | ✅      |
| Frontend              | ✅      |
| Clean Prompt          | ✅      |
| Current Date Handling | ✅      |

---

# ▶️ Running the Project

## 1. Clone the repository

```bash
git clone <your-repository-url>
cd DocuMind
```

## 2. Create a virtual environment

```bash
python -m venv venv
```

Activate it.

### Windows

```bash
venv\Scripts\activate
```

### Linux / macOS

```bash
source venv/bin/activate
```

---

## 3. Install dependencies

```bash
pip install -r requirements.txt
```

---

## 4. Configure environment variables

Create a `.env` file:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Do not commit your API key to Git.

---

## 5. Start the FastAPI server

Depending on the project configuration:

```bash
uvicorn app.main:app --reload
```

The API will then be available locally.

---

# 🧪 Example Workflow

### Step 1

Upload a PDF.

```text
resume.pdf
```

### Step 2

DocuMind processes the document:

```text
Extract
   ↓
Chunk
   ↓
Embed
   ↓
Store in FAISS
```

### Step 3

Ask:

```text
What is the candidate's professional experience?
```

### Step 4

DocuMind:

```text
Question
   ↓
Embedding
   ↓
FAISS Search
   ↓
Relevant Chunks
   ↓
Gemini
```

### Step 5

The application returns:

```text
Answer
+
Source Pages
```

---

# ⚠️ V1 Limitations

DocuMind V1 intentionally keeps the architecture simple.

The current retrieval system primarily relies on:

```text
Top-K similarity search
```

Therefore, the system can sometimes retrieve a chunk that is among the closest results but is not sufficiently relevant to the question.

Other limitations include:

* Basic retrieval filtering
* Basic conversation memory
* No advanced reranking
* No comprehensive RAG evaluation system
* Basic logging
* No production authentication
* No advanced security layer
* No background document-processing workers
* No production database
* No production-scale object storage
* No advanced observability

These are **future improvements**, not requirements for V1.

---

# 🔮 V2 Direction

V2 will focus on improving RAG quality.

Planned improvements include:

```text
Better Retrieval
      ↓
Similarity Threshold
      ↓
Duplicate Removal
      ↓
Better Context Construction
      ↓
Conversation History
      ↓
Follow-up Questions
      ↓
Source/Page Citations
      ↓
Better Answer Formatting
      ↓
Better "I Don't Know" Behavior
      ↓
Document-Specific Chat
      ↓
RAG Evaluation
      ↓
Logging
```

The goal is:

```text
V1
Basic Working RAG
      ↓
V2
Higher Quality RAG
      ↓
Production
Reliable + Secure + Scalable RAG
```

---

# 🎯 Project Goal

DocuMind is being developed as a learning and portfolio project to demonstrate practical understanding of:

* Python
* FastAPI
* REST APIs
* Document processing
* Chunking
* Embeddings
* Vector search
* Semantic search
* RAG
* LangChain
* Gemini / LLM integration
* Prompt engineering
* Conversation history
* Source tracking
* GenAI system design

The implementation is intentionally kept understandable so that every component can be explained and improved incrementally.

---

# 📌 Current Version

**Version:** `V1.0`

**Status:** ✅ Basic RAG system working

**Next milestone:** `V2 — Better Retrieval (Going On)`
