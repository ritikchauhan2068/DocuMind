// ============================================================
// DocuMind Frontend
// ============================================================

const API_BASE = "http://127.0.0.1:8000";


// ============================================================
// STATE
// ============================================================

let currentDocument = null;
let currentSessionId = null;

let documents = [];


// ============================================================
// DOM ELEMENTS
// ============================================================

const fileInput =
    document.getElementById("fileInput");

const documentList =
    document.getElementById("documentList");

const chatContainer =
    document.getElementById("chatContainer");

const questionInput =
    document.getElementById("questionInput");

const sendButton =
    document.getElementById("sendButton");

const chatTitle =
    document.getElementById("chatTitle");

const statusText =
    document.getElementById("statusText");


// ============================================================
// INITIAL STATE
// ============================================================

questionInput.disabled = true;
sendButton.disabled = true;


// ============================================================
// FILE UPLOAD EVENT
// ============================================================

fileInput.addEventListener(
    "change",
    async function () {

        const file = fileInput.files[0];

        if (!file) {
            return;
        }


        // Check PDF
        if (
            file.type !== "application/pdf" &&
            !file.name.toLowerCase().endsWith(".pdf")
        ) {

            alert("Please select a PDF file.");

            fileInput.value = "";

            return;
        }


        await uploadDocument(file);

        fileInput.value = "";
    }
);


// ============================================================
// UPLOAD DOCUMENT
// ============================================================

async function uploadDocument(file) {

    try {

        statusText.textContent =
            "Uploading and processing PDF...";


        const formData =
            new FormData();


        formData.append(
            "file",
            file
        );


        const response =
            await fetch(
                `${API_BASE}/documents/upload`,
                {
                    method: "POST",
                    body: formData
                }
            );


        const data =
            await parseResponse(response);


        if (!response.ok) {

            throw new Error(
                data.detail ||
                data.message ||
                "Document upload failed."
            );
        }


        console.log(
            "Upload response:",
            data
        );


        // Create frontend document object
        const newDocument = {

            id:
                data.document_id,

            name:
                data.filename || file.name,

            pages:
                data.pages || 0,

            chunks:
                data.chunks || 0
        };


        // Add document to list
        documents.push(
            newDocument
        );


        // Update sidebar
        renderDocuments();


        // Automatically select uploaded document
        await selectDocument(
            newDocument
        );


    } catch (error) {

        console.error(
            "Upload error:",
            error
        );


        statusText.textContent =
            "Upload failed.";


        alert(
            error.message
        );
    }
}


// ============================================================
// RENDER DOCUMENT LIST
// ============================================================

function renderDocuments() {

    documentList.innerHTML = "";


    // No documents
    if (documents.length === 0) {

        documentList.innerHTML = `
            <p class="empty-text">
                No documents uploaded.
            </p>
        `;

        return;
    }


    // Render every document
    documents.forEach(doc => {

        // IMPORTANT:
        // Use "document" here for browser DOM.
        // Use "doc" for our PDF object.

        const element =
            document.createElement("div");


        element.className =
            "document-item";


        // Active document
        if (
            currentDocument &&
            currentDocument.id === doc.id
        ) {

            element.classList.add(
                "active"
            );
        }


        element.innerHTML = `
            <div class="document-name">
                📄 ${escapeHtml(doc.name)}
            </div>

            <div class="document-meta">
                ${doc.pages} pages ·
                ${doc.chunks} chunks
            </div>
        `;


        // Click document
        element.addEventListener(
            "click",
            function () {

                selectDocument(doc);

            }
        );


        documentList.appendChild(
            element
        );

    });
}


// ============================================================
// SELECT DOCUMENT
// ============================================================

async function selectDocument(doc) {

    try {

        console.log(
            "Selecting document:",
            doc
        );


        // Set current document
        currentDocument = doc;


        // Reset session
        currentSessionId = null;


        // Update sidebar
        renderDocuments();


        // Update header
        chatTitle.textContent =
            doc.name;


        statusText.textContent =
            `${doc.pages} pages · ${doc.chunks} chunks`;


        // Clear previous chat
        clearChat();


        // Create new chat session
        await createSession(
            doc.id
        );


        // Enable chat
        questionInput.disabled = false;

        sendButton.disabled = false;


        // Focus input
        questionInput.focus();


    } catch (error) {

        console.error(
            "Select document error:",
            error
        );


        questionInput.disabled = true;

        sendButton.disabled = true;


        alert(
            error.message ||
            "Could not create chat session."
        );
    }
}


// ============================================================
// CREATE CHAT SESSION
// ============================================================

async function createSession(
    documentId
) {

    console.log(
        "Creating session for:",
        documentId
    );


    const response =
        await fetch(
            `${API_BASE}/chat/session`,
            {
                method: "POST",

                headers: {
                    "Content-Type":
                        "application/json"
                },

                body: JSON.stringify({

                    document_id:
                        documentId

                })
            }
        );


    const data =
        await parseResponse(response);


    if (!response.ok) {

        throw new Error(
            data.detail ||
            data.message ||
            "Could not create chat session."
        );
    }


    console.log(
        "Session response:",
        data
    );


    currentSessionId =
        data.session_id;


    if (!currentSessionId) {

        throw new Error(
            "Backend did not return session_id."
        );
    }


    console.log(
        "Current session:",
        currentSessionId
    );
}


// ============================================================
// SEND QUESTION
// ============================================================

sendButton.addEventListener(
    "click",
    sendQuestion
);


// ============================================================
// ENTER KEY
// ============================================================

questionInput.addEventListener(
    "keydown",
    function (event) {

        // Enter = send
        // Shift + Enter = new line

        if (
            event.key === "Enter" &&
            !event.shiftKey
        ) {

            event.preventDefault();

            sendQuestion();
        }
    }
);


// ============================================================
// SEND QUESTION FUNCTION
// ============================================================

async function sendQuestion() {

    const question =
        questionInput.value.trim();


    // Empty question
    if (!question) {
        return;
    }


    // No document
    if (!currentDocument) {

        alert(
            "Please select a document first."
        );

        return;
    }


    // No session
    if (!currentSessionId) {

        alert(
            "Chat session is not ready."
        );

        return;
    }


    // Add user message
    addMessage(
        "user",
        question
    );


    // Clear input
    questionInput.value = "";


    // Disable controls
    sendButton.disabled = true;

    questionInput.disabled = true;


    // Loading message
    const loadingId =
        addLoadingMessage();


    try {

        console.log(
            "Sending question:",
            question
        );


        const response =
            await fetch(
                `${API_BASE}/chat`,
                {
                    method: "POST",

                    headers: {
                        "Content-Type":
                            "application/json"
                    },

                    body: JSON.stringify({

                        session_id:
                            currentSessionId,

                        question:
                            question

                    })
                }
            );


        const data =
            await parseResponse(response);


        console.log(
            "Chat response:",
            data
        );


        // Remove loading
        removeMessage(
            loadingId
        );


        if (!response.ok) {

            throw new Error(
                data.detail ||
                data.message ||
                "Chat request failed."
            );
        }


        // Add AI answer
        addMessage(
            "assistant",

            data.answer ||
            "No answer received.",

            data.sources || []
        );


    } catch (error) {

        console.error(
            "Chat error:",
            error
        );


        removeMessage(
            loadingId
        );


        addMessage(
            "assistant",
            `Error: ${error.message}`
        );


    } finally {

        // Enable controls
        sendButton.disabled = false;

        questionInput.disabled = false;

        questionInput.focus();
    }
}


// ============================================================
// ADD MESSAGE
// ============================================================

function addMessage(
    role,
    text,
    sources = []
) {

    // Remove welcome screen
    const welcomeMessage =
        document.getElementById(
            "welcomeMessage"
        );


    if (welcomeMessage) {

        welcomeMessage.remove();
    }


    // Message wrapper
    const message =
        document.createElement("div");


    message.className =
        `message ${role}`;


    // Message content
    const content =
        document.createElement("div");


    content.className =
        "message-content";


    // Safely insert text
    content.innerHTML =
        escapeHtml(
            String(text)
        ).replace(
            /\n/g,
            "<br>"
        );


    // Add content
    message.appendChild(
        content
    );


    // Sources
    if (
        role === "assistant" &&
        Array.isArray(sources) &&
        sources.length > 0
    ) {

        const sourceContainer =
            document.createElement("div");


        sourceContainer.className =
            "sources";


        const sourceTitle =
            document.createElement("strong");


        sourceTitle.textContent =
            "Sources: ";


        sourceContainer.appendChild(
            sourceTitle
        );


        sources.forEach(
            (source, index) => {

                const sourceElement =
                    document.createElement("span");


                sourceElement.className =
                    "source";


                // Support different backend formats
                let page =
                    source?.page ??
                    source?.page_number ??
                    source?.metadata?.page ??
                    null;


                let label;


                if (page !== null) {

                    label =
                        `Page ${page}`;

                } else {

                    label =
                        `Source ${index + 1}`;
                }


                sourceElement.textContent =
                    label;


                sourceContainer.appendChild(
                    sourceElement
                );

            }
        );


        content.appendChild(
            sourceContainer
        );
    }


    // Add message to chat
    chatContainer.appendChild(
        message
    );


    // Scroll down
    scrollToBottom();
}


// ============================================================
// LOADING MESSAGE
// ============================================================

function addLoadingMessage() {

    const id =
        `loading-${Date.now()}`;


    const message =
        document.createElement("div");


    message.id =
        id;


    message.className =
        "message assistant";


    message.innerHTML = `
        <div class="message-content loading">
            Thinking...
        </div>
    `;


    chatContainer.appendChild(
        message
    );


    scrollToBottom();


    return id;
}


// ============================================================
// REMOVE MESSAGE
// ============================================================

function removeMessage(id) {

    const element =
        document.getElementById(id);


    if (element) {

        element.remove();
    }
}


// ============================================================
// CLEAR CHAT
// ============================================================

function clearChat() {

    const documentName =
        currentDocument
            ? escapeHtml(
                currentDocument.name
              )
            : "your document";


    chatContainer.innerHTML = `

        <div
            id="welcomeMessage"
            class="welcome"
        >

            <div class="welcome-icon">
                ✦
            </div>

            <h2>
                Chat with your document
            </h2>

            <p>
                Ask a question about
                ${documentName}
            </p>

        </div>

    `;
}


// ============================================================
// SCROLL CHAT
// ============================================================

function scrollToBottom() {

    chatContainer.scrollTop =
        chatContainer.scrollHeight;
}


// ============================================================
// ESCAPE HTML
// ============================================================

function escapeHtml(value) {

    const temp =
        document.createElement("div");


    temp.textContent =
        value;


    return temp.innerHTML;
}


// ============================================================
// API RESPONSE HELPER
// ============================================================

async function parseResponse(response) {

    const contentType =
        response.headers.get(
            "content-type"
        );


    // JSON response
    if (
        contentType &&
        contentType.includes(
            "application/json"
        )
    ) {

        return await response.json();
    }


    // Non-JSON response
    const text =
        await response.text();


    return {
        detail:
            text ||
            "Server returned an unexpected response."
    };
}