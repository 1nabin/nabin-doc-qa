import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { SlidersHorizontal } from 'lucide-react';
import { ChatPanel } from './components/ChatPanel';
import { DeployGuideView } from './components/DeployGuideView';
import { DocumentSidebar } from './components/DocumentSidebar';
import { FileDropzone } from './components/FileDropzone';
import { ModelSettingsModal } from './components/ModelSettingsModal';
import { SavedRecordsList } from './components/SavedRecordsList';
import { auth, googleProvider } from './firebase';
import {
  clearDocumentMessagesInStore,
  createDocumentRecord,
  deleteDocumentRecordInStore,
  loadDocumentMessages,
  savedRecordToUploadedDocument,
  saveMessagePairToRecord,
  subscribeUserDocuments,
  updateDocumentRecordFile,
  type SavedDocumentSummary,
} from './services/documentStore';
import { prepareFileForGemini } from './services/fileProcessor';
import {
  askDocumentQuestionStream,
  deleteGeminiFile,
  formatGeminiError,
  getStoredModel,
  setStoredModel,
  uploadDocumentToGemini,
} from './services/geminiService';
import type {
  ChatMessage,
  GeminiModelId,
  UploadedDocument,
  UploadProgress,
} from './types/document';

type ActiveView = 'workspace' | 'guide';

const IDLE_PROGRESS: UploadProgress = {
  stage: 'idle',
  percent: 0,
  label: '',
};

function makeId(prefix: string): string {
  return crypto.randomUUID
    ? `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('workspace');
  const [model, setModel] = useState<GeminiModelId>(() => getStoredModel());
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Firebase Auth & Saved Records state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [savedRecords, setSavedRecords] = useState<SavedDocumentSummary[]>([]);
  const [loadingRecordId, setLoadingRecordId] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const [activeDoc, setActiveDoc] = useState<UploadedDocument | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress>(IDLE_PROGRESS);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUpdatingFile, setIsUpdatingFile] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [previousInteractionId, setPreviousInteractionId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const uploadAbortRef = useRef<AbortController | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);

  // Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Subscribe to user's saved Firebase file records only once auth is ready & signed in
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setSavedRecords([]);
      return;
    }

    const unsubscribe = subscribeUserDocuments(
      uid,
      (records) => setSavedRecords(records),
      (err) => {
        console.error('Failed to load saved records:', err);
      }
    );
    return unsubscribe;
  }, [authReady, uid]);

  // Revoke local blob preview URLs on unmount or document swap
  useEffect(() => {
    return () => {
      if (activeDoc?.previewUrl) {
        URL.revokeObjectURL(activeDoc.previewUrl);
      }
    };
  }, [activeDoc]);

  const handleSignIn = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      setUploadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      if (!msg.toLowerCase().includes('popup-closed-by-user')) {
        setUploadError(msg);
      }
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      setSyncNote(null);
    } catch (err) {
      console.error('Sign-out error:', err);
    }
  }, []);

  const handleSaveModel = useCallback((nextModel: GeminiModelId) => {
    setStoredModel(nextModel);
    setModel(nextModel);
    setUploadError(null);
  }, []);

  const handleCancelUpload = useCallback(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setUploadProgress(IDLE_PROGRESS);
  }, []);

  const handleFileSelected = useCallback(
    async (file: File) => {
      setUploadError(null);
      setSyncNote(null);

      uploadAbortRef.current?.abort();
      const controller = new AbortController();
      uploadAbortRef.current = controller;

      try {
        setUploadProgress({
          stage: 'validating',
          percent: 12,
          label: 'Checking file format and size…',
        });

        const prepared = await prepareFileForGemini(file, (label, percent) => {
          setUploadProgress({ stage: 'extracting', percent, label });
        });

        if (controller.signal.aborted) {
          if (prepared.previewUrl) URL.revokeObjectURL(prepared.previewUrl);
          return;
        }

        const uploaded = await uploadDocumentToGemini(
          prepared,
          (progress) => setUploadProgress(progress),
          controller.signal
        );

        if (controller.signal.aborted) {
          if (uploaded.previewUrl) URL.revokeObjectURL(uploaded.previewUrl);
          if (uploaded.geminiFileName) {
            void deleteGeminiFile(uploaded.geminiFileName);
          }
          return;
        }

        let finalDoc: UploadedDocument = uploaded;
        if (user?.uid) {
          try {
            const firestoreId = await createDocumentRecord(user.uid, uploaded);
            finalDoc = { ...uploaded, id: firestoreId, firestoreId };
            setSyncNote('Stored in Firestore');
          } catch (storeErr) {
            console.error('Could not save document record to Firebase:', storeErr);
            setSyncNote('Local session only (Firebase sync failed)');
          }
        }

        setActiveDoc(finalDoc);
        setMessages([]);
        setPreviousInteractionId(null);
        setUploadProgress(IDLE_PROGRESS);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setUploadProgress(IDLE_PROGRESS);
          return;
        }
        setUploadProgress(IDLE_PROGRESS);
        setUploadError(formatGeminiError(err));
      } finally {
        if (uploadAbortRef.current === controller) {
          uploadAbortRef.current = null;
        }
      }
    },
    [user]
  );

  // Update the currently active file and persist the updated file into the existing Firebase record
  const handleUpdateFileSelected = useCallback(
    async (file: File) => {
      if (!activeDoc || isStreaming || isUpdatingFile) return;

      setIsUpdatingFile(true);
      setSyncNote('Uploading updated file…');

      try {
        const prepared = await prepareFileForGemini(file);
        const uploaded = await uploadDocumentToGemini(prepared, () => {});

        // Clean up the replaced remote Gemini file if different
        if (activeDoc.geminiFileName && activeDoc.geminiFileName !== uploaded.geminiFileName) {
          void deleteGeminiFile(activeDoc.geminiFileName);
        }

        let updatedDoc: UploadedDocument = {
          ...uploaded,
          id: activeDoc.id,
          firestoreId: activeDoc.firestoreId,
        };

        if (user?.uid) {
          if (activeDoc.firestoreId) {
            await updateDocumentRecordFile(activeDoc.firestoreId, updatedDoc);
            setSyncNote(`Updated in Firebase · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
          } else {
            const newId = await createDocumentRecord(user.uid, updatedDoc);
            updatedDoc = { ...updatedDoc, id: newId, firestoreId: newId };
            setSyncNote('Saved updated file to Firebase');
          }
        } else {
          setSyncNote(null);
        }

        setActiveDoc(updatedDoc);
        // Reset server interaction chain so subsequent answers read the new updated file
        setPreviousInteractionId(null);
      } catch (err) {
        setSyncNote(formatGeminiError(err));
      } finally {
        setIsUpdatingFile(false);
      }
    },
    [activeDoc, isStreaming, isUpdatingFile, user]
  );

  const handleOpenSavedRecord = useCallback(
    async (record: SavedDocumentSummary) => {
      if (!user?.uid || loadingRecordId) return;
      setLoadingRecordId(record.id);
      setUploadError(null);

      try {
        const savedMsgs = await loadDocumentMessages(user.uid, record.id);
        const docObj = savedRecordToUploadedDocument(record);
        setActiveDoc(docObj);
        setMessages(savedMsgs);
        setPreviousInteractionId(null);
        setSyncNote(
          docObj.transport === 'inline-text'
            ? 'Loaded from Firebase'
            : 'Loaded from Firebase · use "Update File" if expired after 48h'
        );
      } catch (err) {
        setUploadError(
          err instanceof Error ? err.message : 'Could not open saved record from Firebase.'
        );
      } finally {
        setLoadingRecordId(null);
      }
    },
    [loadingRecordId, user]
  );

  const handleDeleteSavedRecord = useCallback(
    async (record: SavedDocumentSummary) => {
      if (!user?.uid) return;
      try {
        if (record.geminiFileName) {
          void deleteGeminiFile(record.geminiFileName);
        }
        await deleteDocumentRecordInStore(user.uid, record.id);
      } catch (err) {
        setUploadError(
          err instanceof Error ? err.message : 'Could not delete record from Firebase.'
        );
      }
    },
    [user]
  );

  const handleSendMessage = useCallback(
    async (question: string) => {
      if (!activeDoc || isStreaming) return;

      const userMessage: ChatMessage = {
        id: makeId('user'),
        role: 'user',
        content: question,
        timestamp: Date.now(),
      };

      const assistantId = makeId('assistant');
      const placeholderAssistant: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
      };

      const priorHistory = messages;
      setMessages((prev) => [...prev, userMessage, placeholderAssistant]);
      setIsStreaming(true);

      chatAbortRef.current?.abort();
      const controller = new AbortController();
      chatAbortRef.current = controller;

      try {
        const result = await askDocumentQuestionStream({
          model,
          doc: activeDoc,
          question,
          history: priorHistory,
          previousInteractionId,
          signal: controller.signal,
          onChunk: (deltaText) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + deltaText } : m
              )
            );
          },
        });

        if (result.interactionId) {
          setPreviousInteractionId(result.interactionId);
        }

        const finalAnswer =
          result.text ||
          (controller.signal.aborted
            ? '*Generation stopped.*'
            : 'I could not generate a response for that question. Please try rephrasing it.');

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: finalAnswer, timestamp: Date.now() } : m
          )
        );

        // Persist the Q&A exchange to the Firebase record when signed in
        if (user?.uid && activeDoc.firestoreId && !controller.signal.aborted && result.text) {
          const nextQuestionCount =
            priorHistory.filter((m) => m.role === 'user' && !m.isError).length + 1;
          try {
            await saveMessagePairToRecord(
              user.uid,
              activeDoc.firestoreId,
              question,
              finalAnswer,
              nextQuestionCount
            );
            setSyncNote('Synced to Firebase');
          } catch (storeErr) {
            console.error('Could not persist chat turn to Firebase:', storeErr);
          }
        }
      } catch (err) {
        const friendly = formatGeminiError(err);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: friendly, isError: true, timestamp: Date.now() }
              : m
          )
        );
      } finally {
        setIsStreaming(false);
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
        }
      }
    },
    [activeDoc, isStreaming, messages, model, previousInteractionId, user]
  );

  const handleStopStreaming = useCallback(() => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setIsStreaming(false);
  }, []);

  const handleRetryLastQuestion = useCallback(() => {
    if (isStreaming) return;
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === lastUser.id);
      return idx >= 0 ? prev.slice(0, idx) : prev;
    });
    window.setTimeout(() => {
      void handleSendMessage(lastUser.content);
    }, 0);
  }, [handleSendMessage, isStreaming, messages]);

  const handleClearChat = useCallback(() => {
    chatAbortRef.current?.abort();
    setIsStreaming(false);
    setMessages([]);
    setPreviousInteractionId(null);

    if (user?.uid && activeDoc?.firestoreId) {
      void clearDocumentMessagesInStore(user.uid, activeDoc.firestoreId).catch((err) => {
        console.error('Could not clear messages in Firebase:', err);
      });
    }
  }, [activeDoc, user]);

  const handleStartOver = useCallback(() => {
    chatAbortRef.current?.abort();
    uploadAbortRef.current?.abort();
    setIsStreaming(false);

    // Only delete remote Gemini file if this document is NOT saved in Firebase
    if (activeDoc?.geminiFileName && !activeDoc.firestoreId) {
      void deleteGeminiFile(activeDoc.geminiFileName);
    }

    setActiveDoc(null);
    setMessages([]);
    setPreviousInteractionId(null);
    setUploadProgress(IDLE_PROGRESS);
    setUploadError(null);
    setSyncNote(null);
  }, [activeDoc]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveView('workspace')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 transition-colors hover:text-blue-700 whitespace-nowrap shrink-0"
        >
          Nabin
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav aria-label="Primary" className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveView('workspace')}
            className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'workspace'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setActiveView('guide')}
            className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'guide'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Deploy Guide
          </button>
          {authReady && (
            <button
              type="button"
              onClick={() => void (user ? handleSignOut() : handleSignIn())}
              className="border-b-2 border-transparent py-4 text-slate-600 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              {user ? 'Sign Out' : 'Sign In'}
            </button>
          )}
        </nav>

        {/* Zone 3: Single primary model settings action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Model</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      {activeView === 'guide' ? (
        <DeployGuideView onBackToWorkspace={() => setActiveView('workspace')} />
      ) : activeDoc ? (
        <div className="flex min-h-0 flex-1 flex-col lg:h-[calc(100vh-3.5rem)] lg:flex-row">
          <DocumentSidebar
            document={activeDoc}
            messageCount={messages.length}
            isStreaming={isStreaming}
            isUpdatingFile={isUpdatingFile}
            isSignedIn={Boolean(user)}
            syncNote={syncNote}
            onSelectQuestion={(q) => void handleSendMessage(q)}
            onUpdateFileSelected={(f) => void handleUpdateFileSelected(f)}
            onSignIn={() => void handleSignIn()}
            onClearChat={handleClearChat}
            onStartOver={handleStartOver}
          />
          <ChatPanel
            document={activeDoc}
            messages={messages}
            isStreaming={isStreaming}
            onSendMessage={(q) => void handleSendMessage(q)}
            onStopStreaming={handleStopStreaming}
            onRetryLastQuestion={handleRetryLastQuestion}
          />
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
          <FileDropzone
            progress={uploadProgress}
            error={uploadError}
            onFileSelected={(file) => void handleFileSelected(file)}
            onCancelUpload={handleCancelUpload}
            onDismissError={() => setUploadError(null)}
          />
          <div className="px-4 pb-12 sm:px-6">
            <SavedRecordsList
              authReady={authReady}
              userEmail={user?.email ?? null}
              records={savedRecords}
              loadingRecordId={loadingRecordId}
              onSignIn={() => void handleSignIn()}
              onOpenRecord={(rec) => void handleOpenSavedRecord(rec)}
              onDeleteRecord={(rec) => void handleDeleteSavedRecord(rec)}
            />
          </div>
        </div>
      )}

      <ModelSettingsModal
        isOpen={settingsOpen}
        model={model}
        onSave={handleSaveModel}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
