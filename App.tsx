
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ScriptInput, GenerationStatus, Project } from './types';
import { 
  OUTLINE_PROMPT_TEMPLATE, 
  CHAPTER_PROMPT_TEMPLATE, 
  SYSTEM_INSTRUCTION,
  INTRO_PROMPT_TEMPLATE, 
  OUTRO_PROMPT_TEMPLATE,
  INTRO_STYLES,
  OUTRO_STYLES,
  AI_MODELS,
  DEFAULT_MODEL
} from './constants';
import { createChatSession, sendMessageStream, callGeminiAPI, isRetryableError } from './services/geminiService';
import InputSection from './components/InputSection';
import OutputSection from './components/OutputSection';
import HistoryAccordion from './components/HistoryAccordion';
import { Chat } from '@google/genai';

const PROJECTS_STORAGE_KEY = 'sleepy_script_projects_backup_v2';

function App() {
  // --- STATE ---
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  
  // Settings State
  const [apiKeys, setApiKeys] = useState<string[]>([]);
  const [systemInstruction, setSystemInstruction] = useState<string>(SYSTEM_INSTRUCTION);
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_MODEL);
  
  // UI State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeSettingsTab, setActiveSettingsTab] = useState<'api' | 'system'>('api');

  // Temporary State for Settings Inputs
  const [tempApiKeys, setTempApiKeys] = useState('');
  const [tempSystemInstruction, setTempSystemInstruction] = useState('');
  const [tempSelectedModel, setTempSelectedModel] = useState(DEFAULT_MODEL);

  // Testing API State
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [testStatus, setTestStatus] = useState<{success: boolean, message: string} | null>(null);

  // Refs
  const chatSessionRef = useRef<Chat | null>(null);
  const currentRunningIdRef = useRef<string | null>(null);
  const keyRotationIndexRef = useRef(0);
  const isBatchRunningRef = useRef(false);
  // Ref to store specific IDs allowed to run (Selection Filter)
  const batchQueueIdsRef = useRef<Set<string> | null>(null);

  // --- INITIALIZATION ---
  useEffect(() => {
    // 1. Load Keys
    const savedKeys = localStorage.getItem('sleepy_script_api_keys');
    if (savedKeys) {
      try {
        const parsed = JSON.parse(savedKeys);
        setApiKeys(parsed);
        setTempApiKeys(parsed.join('\n'));
      } catch (e) { console.error("Failed to load keys", e); }
    }

    // 2. Load System Instruction
    const savedSystem = localStorage.getItem('sleepy_script_system_instruction');
    if (savedSystem) {
      setSystemInstruction(savedSystem);
      setTempSystemInstruction(savedSystem);
    } else {
      setTempSystemInstruction(SYSTEM_INSTRUCTION);
    }

    // 3. Load Selected Model
    const savedModel = localStorage.getItem('sleepy_script_selected_model');
    if (savedModel) {
        const isValid = AI_MODELS.some(m => m.id === savedModel);
        if (isValid) {
            setSelectedModel(savedModel);
            setTempSelectedModel(savedModel);
        } else {
            // Fallback if saved model is deprecated (e.g. 1.5)
            setSelectedModel(DEFAULT_MODEL);
            setTempSelectedModel(DEFAULT_MODEL);
        }
    } else {
        setSelectedModel(DEFAULT_MODEL);
        setTempSelectedModel(DEFAULT_MODEL);
    }

    // 4. AUTO-LOAD PROJECTS (CRITICAL FOR DATA SAFETY)
    try {
        const savedProjects = localStorage.getItem(PROJECTS_STORAGE_KEY);
        if (savedProjects) {
            const parsedProjects: Project[] = JSON.parse(savedProjects);
            // Reset any "Running" states to "Pending" or "Error" because the session was lost
            const cleanProjects = parsedProjects.map(p => {
                if ([GenerationStatus.WRITING, GenerationStatus.ANALYZING, GenerationStatus.INITIALIZING].includes(p.status)) {
                    return { ...p, status: GenerationStatus.PENDING, error: "Đã dừng đột ngột (Reload)" };
                }
                return p;
            });
            setProjects(cleanProjects);
        }
    } catch (e) {
        console.error("Failed to load projects backup", e);
    }
  }, []);

  // --- AUTO-SAVE LOGIC ---
  // Debounce save to prevent performance lag during streaming
  useEffect(() => {
    const timer = setTimeout(() => {
        if (projects.length > 0) {
            localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
        }
    }, 1000); // Save 1 second after last state change

    return () => clearTimeout(timer);
  }, [projects]);


  // --- HELPERS ---

  const handleSaveSettings = () => {
    // Save Keys
    const keysToSave = tempApiKeys.split('\n').map(k => k.trim()).filter(k => k.length > 0);
    setApiKeys(keysToSave);
    localStorage.setItem('sleepy_script_api_keys', JSON.stringify(keysToSave));

    // Save System Instruction
    setSystemInstruction(tempSystemInstruction);
    localStorage.setItem('sleepy_script_system_instruction', tempSystemInstruction);

    // Save Selected Model
    setSelectedModel(tempSelectedModel);
    localStorage.setItem('sleepy_script_selected_model', tempSelectedModel);

    setIsSettingsOpen(false);
  };

  const handleTestConnection = async () => {
    // Use temp keys if user is editing
    const keysStr = tempApiKeys.trim();
    if (!keysStr) {
        setTestStatus({ success: false, message: "Chưa nhập API Key!" });
        return;
    }

    const keysToTest = keysStr.split('\n').map(k => k.trim()).filter(k => k);
    if (keysToTest.length === 0) {
        setTestStatus({ success: false, message: "Key không hợp lệ." });
        return;
    }

    setIsTestingKey(true);
    setTestStatus(null);
    
    try {
        // Test with the first available key and the CURRENTLY SELECTED (temp) model
        const resultText = await callGeminiAPI("Say Hello", keysToTest[0], tempSelectedModel);
        
        if (resultText) {
            setTestStatus({ success: true, message: `✅ Kết nối OK!\nPhản hồi: "${resultText}"` });
        } else {
            setTestStatus({ success: false, message: "Kết nối được nhưng không có phản hồi text." });
        }
    } catch (e: any) {
        setTestStatus({ success: false, message: e.message });
    } finally {
        setIsTestingKey(false);
    }
  };

  const getNextApiKey = (): string | undefined => {
    if (apiKeys.length === 0) return undefined; 
    const key = apiKeys[keyRotationIndexRef.current % apiKeys.length];
    keyRotationIndexRef.current += 1; 
    return key;
  };

  const getActiveProject = () => projects.find(p => p.id === activeProjectId) || null;

  const updateProject = (id: string, updates: Partial<Project>) => {
    setProjects(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
  };

  const addProjectToQueue = (inputs: ScriptInput[]) => {
    const newProjects: Project[] = inputs.map(input => ({
      id: `proj-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      input,
      status: GenerationStatus.PENDING,
      steps: [],
      createdAt: Date.now()
    }));

    setProjects(prev => [...prev, ...newProjects]);
    
    // If nothing is selected, select the first new one
    if (!activeProjectId && newProjects.length > 0) {
      setActiveProjectId(newProjects[0].id);
    }
  };

  // REFACTORED: Handle Bulk Deletion efficiently
  const handleRemoveProjects = (ids: string[]) => {
    const idsSet = new Set(ids);
    
    setProjects(prev => {
        const newProjects = prev.filter(p => !idsSet.has(p.id));
        // FORCE SAVE on Delete
        localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(newProjects));
        return newProjects;
    });

    if (activeProjectId && idsSet.has(activeProjectId)) {
      setActiveProjectId(null);
    }
    
    if (currentRunningIdRef.current && idsSet.has(currentRunningIdRef.current)) {
      handleStopBatch(); // Stop if the active one is deleted
    }
  };
  
  const clearCompletedProjects = () => {
    if (window.confirm("Bạn có chắc muốn xóa tất cả các dự án đã hoàn thành khỏi danh sách?")) {
        setProjects(prev => {
            const newProjects = prev.filter(p => p.status !== GenerationStatus.COMPLETED);
            localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(newProjects));
            return newProjects;
        });
    }
  };

  const cleanJsonResult = (text: string) => {
    let clean = text.replace(/```json/g, '').replace(/```/g, '').trim();
    return clean;
  };
  
  // --- DOWNLOAD HELPERS ---
  
  const handleExportFull = (p: Project) => {
      let content = `TOPIC: ${p.input.topic}\n\n`;
      content += `========================================\n`;
      content += `GENERATED ON: ${new Date(p.createdAt).toLocaleString()}\n`;
      content += `========================================\n\n`;

      // REMOVED: Duplicate Outline Block
      // The outline is now contained within p.steps[0] ("✅ Dàn Ý Chi Tiết")

      p.steps.forEach(step => {
          content += `\n----------------------------------------\n`;
          content += `>>> ${step.title.toUpperCase()} <<<\n`;
          content += `----------------------------------------\n`;
          content += `${step.content}\n`;
      });

      const blob = new Blob([content], {type: 'text/plain'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      const safeTitle = p.input.topic.replace(/[^a-z0-9]/gi, '_').substring(0, 30);
      link.download = `FULL_${safeTitle}.txt`;
      link.click();
  };

  const handleDownloadStep = (title: string, content: string) => {
      const blob = new Blob([content], {type: 'text/plain'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      const safeFilename = title.replace(/[^a-z0-9]/gi, '_').substring(0, 30);
      link.download = `${safeFilename}.txt`;
      link.click();
  };

  // --- CONTROL HANDLERS ---

  const handleStartBatch = (specificIds?: string[]) => {
    if (specificIds && specificIds.length > 0) {
        batchQueueIdsRef.current = new Set(specificIds);
    } else {
        batchQueueIdsRef.current = null; // Run all
    }
    setIsBatchRunning(true);
    isBatchRunningRef.current = true;
  };

  // STOP LOGIC: Only stops the loop, does NOT clear projects
  const handleStopBatch = () => {
    // 1. Unset running flags to stop automation loop
    setIsBatchRunning(false);
    isBatchRunningRef.current = false;
    
    // 2. Clear filters to allow manual selection again
    batchQueueIdsRef.current = null; 
    
    // NOTE: We intentionally DO NOT manipulate the projects array here.
    // The `executeProjectWorkflow` will detect the flag change and exit gracefully.
  };

  // --- STATS CALCULATION ---
  const stats = useMemo(() => {
    const completed = projects.filter(p => p.status === GenerationStatus.COMPLETED).length;
    const error = projects.filter(p => p.status === GenerationStatus.ERROR).length;
    const pending = projects.filter(p => p.status === GenerationStatus.PENDING).length;
    
    // Estimate word count based on steps content length (rough approximation: 5 chars per word)
    const totalChars = projects.reduce((acc, p) => {
        return acc + p.steps.reduce((sAcc, s) => sAcc + s.content.length, 0);
    }, 0);
    const totalWords = Math.round(totalChars / 5);

    return { completed, error, pending, totalWords };
  }, [projects]);


  // --- MAIN WORKFLOW LOGIC ---

  const executeProjectWorkflow = async (project: Project) => {
    chatSessionRef.current = null;
    currentRunningIdRef.current = project.id;
    
    // Check stop signal
    if (!isBatchRunningRef.current) return;

    // Preserve existing steps if any (don't clear steps on restart unless empty)
    updateProject(project.id, { 
      status: GenerationStatus.INITIALIZING, 
      error: undefined,
    });

    // --- AUTO-ROTATION HELPER ---
    // This wrapper automatically catches 429/403 errors, switches keys, creates a new session, and retries.
    const generateWithRotation = async (prompt: string, onChunk?: (text: string) => void) => {
        let attempts = 0;
        // Allow trying each key once before failing
        const maxAttempts = apiKeys.length > 0 ? apiKeys.length + 1 : 1; 

        while (attempts < maxAttempts) {
            try {
                // Lazy init session if null or if we need a refresh
                if (!chatSessionRef.current) {
                    const currentKey = getNextApiKey();
                    chatSessionRef.current = createChatSession(currentKey, systemInstruction, selectedModel);
                }

                const result = await sendMessageStream(chatSessionRef.current, prompt, (chunk) => {
                    if (onChunk) onChunk(chunk);
                });
                return result; // Success

            } catch (error: any) {
                if (isRetryableError(error) && apiKeys.length > 1) {
                    console.warn(`[Auto-Rotate] Encountered error: ${error.message}. Switching key...`);
                    
                    // Force session reset
                    chatSessionRef.current = null; 
                    
                    // getNextApiKey() internally increments the index, so calling it next loop gets the next key.
                    // We just need to ensure the loop continues.
                    attempts++;
                    
                    // Small delay to be polite
                    await new Promise(r => setTimeout(r, 1000));
                    continue;
                } else {
                    throw error; // Fatal error or no more keys
                }
            }
        }
        throw new Error("All API Keys exhausted (Quota Exceeded).");
    };


    try {
      // Init first session
      const currentKey = getNextApiKey();
      chatSessionRef.current = createChatSession(currentKey, systemInstruction, selectedModel); 

      // ==========================================================
      // PHASE 1: CREATE OUTLINE
      // ==========================================================
      if (!isBatchRunningRef.current) return;
      updateProject(project.id, { status: GenerationStatus.ANALYZING });
      
      const outlinePrompt = OUTLINE_PROMPT_TEMPLATE.replace('{TOPIC}', project.input.topic);
      let outlineJsonStr = "";
      
      const outlineStepId = `step-outline-${Date.now()}`;
      updateProject(project.id, {
        steps: [{ id: outlineStepId, title: "📑 Đang tạo dàn ý...", content: "Đang phân tích chủ đề..." }]
      });

      // USE WRAPPER
      await generateWithRotation(outlinePrompt, (chunk) => {
         if (!isBatchRunningRef.current) return; 
         outlineJsonStr += chunk;
      });

      if (!isBatchRunningRef.current) {
        updateProject(project.id, { status: GenerationStatus.PENDING, error: "Đã dừng bởi người dùng" });
        return;
      }

      let chapterTitles: string[] = [];
      try {
        chapterTitles = JSON.parse(cleanJsonResult(outlineJsonStr));
        if (!Array.isArray(chapterTitles) || chapterTitles.length === 0) throw new Error("Invalid outline format");
        
        updateProject(project.id, { outline: chapterTitles });
        
        setProjects(prev => prev.map(p => {
            if (p.id !== project.id) return p;
            const newSteps = [...p.steps];
            if(newSteps[0]) {
                newSteps[0].title = "✅ Dàn Ý Chi Tiết";
                newSteps[0].content = chapterTitles.join('\n');
            }
            return { ...p, steps: newSteps };
        }));

      } catch (e) {
        throw new Error("Không thể tạo dàn ý JSON. AI trả về: " + outlineJsonStr.substring(0, 100) + "...");
      }

      // ==========================================================
      // PHASE 2.0: INTRO
      // ==========================================================
      if (!isBatchRunningRef.current) {
        updateProject(project.id, { status: GenerationStatus.PENDING, error: "Đã dừng giữa chừng" });
        return;
      }
      
      updateProject(project.id, { status: GenerationStatus.WRITING });
      
      const selectedIntroStyle = INTRO_STYLES[Math.floor(Math.random() * INTRO_STYLES.length)];
      const introPrompt = INTRO_PROMPT_TEMPLATE
          .replace('{TOPIC}', project.input.topic)
          .replace('{SELECTED_INTRO_STYLE}', selectedIntroStyle);
      
      const introStepId = `step-intro-${Date.now()}`;
      
      setProjects(prev => prev.map(p => {
          if (p.id !== project.id) return p;
          return {
              ...p,
              steps: [...p.steps, { id: introStepId, title: `⏳ Đang viết Mở bài (Intro)...`, content: '' }]
          };
      }));

      let introFullText = "";
      // USE WRAPPER
      await generateWithRotation(introPrompt, (chunk) => {
         if (!isBatchRunningRef.current) return;
         introFullText += chunk;
         setProjects(prev => prev.map(p => {
              if (p.id !== project.id) return p;
              const newSteps = [...p.steps];
              const currentStep = newSteps.find(s => s.id === introStepId);
              if (currentStep) currentStep.content += chunk;
              return { ...p, steps: newSteps };
         }));
      });

      setProjects(prev => prev.map(p => {
          if (p.id !== project.id) return p;
          const newSteps = [...p.steps];
          const currentStep = newSteps.find(s => s.id === introStepId);
          if (currentStep) currentStep.title = `✅ Mở bài (Intro)`;
          return { ...p, steps: newSteps };
      }));


      // ==========================================================
      // PHASE 2.1: WRITING CHAPTERS (12 Chapters)
      // ==========================================================
      const chaptersToProcess = chapterTitles.slice(0, 12);
      
      for (let i = 0; i < chaptersToProcess.length; i++) {
        if (!isBatchRunningRef.current) {
            updateProject(project.id, { status: GenerationStatus.PENDING, error: "Đã dừng giữa chừng" });
            return;
        }

        const chapterTitle = chaptersToProcess[i];
        
        let previousContext = "";
        setProjects(currentProjects => {
            const p = currentProjects.find(proj => proj.id === project.id);
            if (p && p.steps.length > 0) {
                const lastContent = p.steps[p.steps.length - 1].content;
                previousContext = lastContent.slice(-500);
            }
            return currentProjects;
        });

        const stepId = `step-ch${i}-${Date.now()}`;
        
        setProjects(prev => prev.map(p => {
          if (p.id !== project.id) return p;
          return {
            ...p,
            steps: [...p.steps, { id: stepId, title: `⏳ Đang viết Chương ${i+1}: ${chapterTitle}`, content: '' }]
          };
        }));

        let specialConstraint = "";
        if (i === 0) {
            specialConstraint = "CONTEXT: The Intro has just finished welcoming the listener. DO NOT say 'Hello', 'Welcome', or 'Imagine' again. Start DIRECTLY with the first scientific fact or history of the topic.";
        } else if (i === chaptersToProcess.length - 1) {
            specialConstraint = "CONTEXT: A dedicated Outro section will follow this chapter. You MUST NOT say 'Goodnight', 'Sleep well', or 'In conclusion'. Just finish the final scientific fact gently.";
        } else {
            specialConstraint = "CONTEXT: Continue the smooth flow from the previous chapter. No greetings or conclusions.";
        }

        const chapterPrompt = CHAPTER_PROMPT_TEMPLATE
            .replace('{CHAPTER_NUMBER}', (i + 1).toString())
            .replace('{CHAPTER_TITLE}', chapterTitle)
            .replace('{PREVIOUS_CONTEXT_LAST_500_CHARS}', previousContext || "Bắt đầu câu chuyện.")
            .replace('{SPECIAL_CONSTRAINT}', specialConstraint); 

        // USE WRAPPER
        await generateWithRotation(chapterPrompt, (chunk) => {
            if (!isBatchRunningRef.current) return; 
            setProjects(prev => prev.map(p => {
                if (p.id !== project.id) return p;
                const newSteps = [...p.steps];
                const currentStep = newSteps.find(s => s.id === stepId);
                if (currentStep) currentStep.content += chunk;
                return { ...p, steps: newSteps };
            }));
        });

        setProjects(prev => prev.map(p => {
            if (p.id !== project.id) return p;
            const newSteps = [...p.steps];
            const currentStep = newSteps.find(s => s.id === stepId);
            if (currentStep) currentStep.title = `✅ Chương ${i+1}: ${chapterTitle}`;
            return { ...p, steps: newSteps };
        }));

        const isGemini3 = selectedModel.includes('gemini-3');
        const delay = isGemini3 ? 15000 : 5000;
        await new Promise(r => setTimeout(r, delay));
      }

      // ==========================================================
      // PHASE 2.2: OUTRO
      // ==========================================================
      if (!isBatchRunningRef.current) {
          updateProject(project.id, { status: GenerationStatus.PENDING, error: "Đã dừng giữa chừng" });
          return;
      }

      const selectedOutroStyle = OUTRO_STYLES[Math.floor(Math.random() * OUTRO_STYLES.length)];
      const outroPrompt = OUTRO_PROMPT_TEMPLATE
          .replace('{TOPIC}', project.input.topic)
          .replace('{SELECTED_OUTRO_STYLE}', selectedOutroStyle);
      
      const outroStepId = `step-outro-${Date.now()}`;
      
      setProjects(prev => prev.map(p => {
          if (p.id !== project.id) return p;
          return {
              ...p,
              steps: [...p.steps, { id: outroStepId, title: `⏳ Đang viết Kết bài (Outro)...`, content: '' }]
          };
      }));

      // USE WRAPPER
      await generateWithRotation(outroPrompt, (chunk) => {
         if (!isBatchRunningRef.current) return;
         setProjects(prev => prev.map(p => {
              if (p.id !== project.id) return p;
              const newSteps = [...p.steps];
              const currentStep = newSteps.find(s => s.id === outroStepId);
              if (currentStep) currentStep.content += chunk;
              return { ...p, steps: newSteps };
         }));
      });

      setProjects(prev => prev.map(p => {
          if (p.id !== project.id) return p;
          const newSteps = [...p.steps];
          const currentStep = newSteps.find(s => s.id === outroStepId);
          if (currentStep) currentStep.title = `✅ Kết bài (Outro)`;
          return { ...p, steps: newSteps };
      }));


      // ==========================================================
      // PHASE 3: COMPLETION (REMOVED METADATA)
      // ==========================================================

      if (isBatchRunningRef.current) {
        // --- FINAL COMPLETION SAVE ---
        setProjects(prev => {
           const updated = prev.map(p => p.id === project.id ? { 
               ...p, 
               status: GenerationStatus.COMPLETED
           } : p);
           localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(updated));
           return updated;
        });

      } else {
        updateProject(project.id, { status: GenerationStatus.PENDING });
      }

    } catch (err: any) {
      console.error(`Error in project ${project.id}:`, err);
      updateProject(project.id, { 
        status: GenerationStatus.ERROR, 
        error: err.message || "Lỗi xử lý" 
      });
    } finally {
      currentRunningIdRef.current = null;
    }
  };

  // --- AUTOMATION LOOP ---
  useEffect(() => {
    // Check if batch should run and if nothing is currently running
    if (!isBatchRunning || currentRunningIdRef.current) return;

    // FIND NEXT PROJECT: Must be PENDING AND (if filter exists, must be in filter)
    const nextProject = projects.find(p => 
        p.status === GenerationStatus.PENDING && 
        (batchQueueIdsRef.current === null || batchQueueIdsRef.current.has(p.id))
    );

    if (nextProject) {
      setActiveProjectId(nextProject.id);
      executeProjectWorkflow(nextProject);
    } else {
      // If no pending projects (that match criteria), stop the batch
      setIsBatchRunning(false);
      isBatchRunningRef.current = false;
      batchQueueIdsRef.current = null;
      // IMPORTANT: Clear active project to return to Dashboard view
      setActiveProjectId(null);
    }
  }, [projects, isBatchRunning]);

  const activeProject = getActiveProject();
  const completedProjects = projects.filter(p => p.status === GenerationStatus.COMPLETED);

  // Manual Input Handlers
  const [manualInput, setManualInput] = useState<ScriptInput>({ topic: '', specialRequests: '', transcript: '' });
  const handleManualInputChange = (field: keyof ScriptInput, value: string) => {
    setManualInput(prev => ({ ...prev, [field]: value }));
  };
  const handleAddManualToQueue = () => {
    if(!manualInput.topic) return; 
    addProjectToQueue([manualInput]);
    setManualInput({ topic: '', specialRequests: '', transcript: '' });
  };

  return (
    <div className="flex flex-col h-screen bg-[#0b0e14] text-slate-200 overflow-hidden font-sans">
      
      {/* HEADER */}
      <header className="h-14 bg-[#0f1219] border-b border-[#1e232e] flex items-center justify-between px-6 shrink-0 z-20">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/10">
            <span className="text-lg">🌙</span>
          </div>
          <div className="flex flex-col">
            <h1 className="text-sm font-bold tracking-wider text-indigo-100 leading-tight">
              SLEEPY SCRIPT <span className="text-indigo-400">AI</span>
            </h1>
            <span className="text-[10px] text-slate-500 font-medium tracking-widest uppercase">Batch Processor V3.0</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
           <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161b22] border border-[#242c38]">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Keys Available: <span className={apiKeys.length > 0 ? "text-indigo-400" : "text-slate-500"}>{apiKeys.length > 0 ? apiKeys.length : 'ENV'}</span>
              </span>
           </div>
           
           <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161b22] border border-[#242c38]">
              <span className="text-[10px] font-bold text-slate-300">
                Model: <span className="text-violet-400">{AI_MODELS.find(m => m.id === selectedModel)?.name || 'Unknown'}</span>
              </span>
           </div>

           <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161b22] border border-[#242c38]">
              <div className={`w-2 h-2 rounded-full ${isBatchRunning ? 'bg-green-500 animate-pulse' : 'bg-slate-600'}`}></div>
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                {isBatchRunning ? 'Processing Batch' : 'System Idle'}
              </span>
           </div>
           
           {/* Settings Button */}
           <button 
             onClick={() => setIsSettingsOpen(true)}
             className="w-8 h-8 rounded-full bg-[#161b22] border border-[#242c38] flex items-center justify-center hover:bg-indigo-900/20 hover:border-indigo-500/50 hover:text-indigo-400 transition-all text-slate-400"
             title="Cài đặt hệ thống"
           >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
           </button>
        </div>
      </header>

      {/* BODY */}
      <div className="flex flex-1 overflow-hidden">
        
        {/* LEFT SIDEBAR - CONTROL PANEL */}
        <aside className="w-[420px] bg-[#0f1219] border-r border-[#1e232e] flex flex-col z-10 shadow-xl shrink-0">
           <InputSection 
              manualInput={manualInput} 
              onManualChange={handleManualInputChange} 
              onAddManual={handleAddManualToQueue}
              
              projects={projects}
              activeProjectId={activeProjectId}
              onSelectProject={setActiveProjectId}
              onRemoveProject={(id) => handleRemoveProjects([id])}
              onAddFiles={(files) => addProjectToQueue(files)}
              
              isBatchRunning={isBatchRunning}
              onStartBatch={handleStartBatch}
              onStopBatch={handleStopBatch}
              
              // Only needed for idea generation in InputSection
              apiKeys={apiKeys} 
              onApiKeysChange={(keys) => { /* Logic moved to Header Settings */ }}
              selectedModel={selectedModel} // Pass selected model
            />
        </aside>

        {/* RIGHT MAIN - WORKSPACE */}
        <main className="flex-1 bg-[#0b0e14] relative flex flex-col min-w-0">
           {!activeProject ? (
             // --- IDLE / DASHBOARD VIEW ---
             <div className="flex-1 flex flex-col items-center justify-start p-8 bg-gradient-to-b from-[#0b0e14] to-[#11141c] overflow-y-auto">
                <div className="max-w-4xl w-full grid grid-cols-2 gap-8 mb-8 mt-4 shrink-0">
                   {/* Stat Card 1 */}
                   <div className="bg-[#161b22] border border-[#242c38] p-8 rounded-2xl shadow-xl flex flex-col items-center justify-center gap-2 hover:border-indigo-500/30 transition-colors">
                      <div className="w-12 h-12 rounded-full bg-green-900/20 text-green-400 flex items-center justify-center mb-2">
                         <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                      </div>
                      <span className="text-4xl font-black text-slate-100">{stats.completed}</span>
                      <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Kịch bản hoàn thành</span>
                   </div>
                   
                   {/* Stat Card 2 */}
                   <div className="bg-[#161b22] border border-[#242c38] p-8 rounded-2xl shadow-xl flex flex-col items-center justify-center gap-2 hover:border-indigo-500/30 transition-colors">
                      <div className="w-12 h-12 rounded-full bg-indigo-900/20 text-indigo-400 flex items-center justify-center mb-2">
                         <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                      </div>
                      <span className="text-4xl font-black text-slate-100">{(stats.totalWords / 1000).toFixed(1)}k</span>
                      <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Tổng số từ (Ước tính)</span>
                   </div>
                </div>

                {/* --- HISTORY ACCORDION --- */}
                {completedProjects.length > 0 && (
                   <HistoryAccordion 
                      projects={completedProjects}
                      onExportFull={handleExportFull}
                      onDownloadStep={handleDownloadStep}
                      onClearAll={clearCompletedProjects}
                   />
                )}

                {/* Idle Footer */}
                <div className="flex gap-8 text-slate-600 text-sm font-medium mt-auto">
                   <span>Hàng chờ: <b className="text-slate-400">{stats.pending}</b></span>
                   <span>Lỗi: <b className="text-red-400">{stats.error}</b></span>
                </div>
                
                {apiKeys.length === 0 ? (
                    <p className="mt-8 text-amber-500 text-sm font-bold animate-pulse cursor-pointer flex items-center gap-2 hover:text-amber-400" onClick={() => setIsSettingsOpen(true)}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        Chào mừng! Bạn chưa nhập API Key. Bấm vào đây để cấu hình ngay.
                    </p>
                ) : (
                    <p className="mt-8 text-slate-600 text-xs italic opacity-50">Chọn một dự án từ danh sách để bắt đầu làm việc</p>
                )}
             </div>
           ) : (
             // --- ACTIVE WORKSPACE VIEW ---
             <div className="flex-1 flex flex-col h-full overflow-hidden">
                {/* Workspace Header */}
                <div className="px-6 py-4 border-b border-[#1e232e] bg-[#0b0e14] flex justify-between items-center shrink-0">
                   <div className="flex items-center gap-4">
                      <h2 className="text-lg font-bold text-slate-100 truncate max-w-xl">
                        {activeProject.input.topic}
                      </h2>
                      <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${
                          activeProject.status === GenerationStatus.COMPLETED ? 'border-green-900 text-green-400 bg-green-900/10' :
                          activeProject.status === GenerationStatus.ERROR ? 'border-red-900 text-red-400 bg-red-900/10' :
                          activeProject.status === GenerationStatus.PENDING ? 'border-slate-700 text-slate-400' :
                          'border-indigo-900 text-indigo-400 bg-indigo-900/10 animate-pulse'
                        }`}>
                          {activeProject.status}
                      </span>
                   </div>
                   
                   {!isBatchRunning && activeProject.status === GenerationStatus.PENDING && (
                        <button 
                          onClick={() => handleStartBatch()}
                          className="px-6 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold uppercase rounded flex items-center gap-2 transition-all shadow-lg shadow-indigo-900/20"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                          CHẠY NGAY
                        </button>
                   )}
                   {isBatchRunning && (
                       <button 
                          onClick={handleStopBatch}
                          className="px-6 py-2.5 bg-red-600 hover:bg-red-500 text-white text-xs font-bold uppercase rounded flex items-center gap-2 transition-all shadow-lg shadow-red-900/40 animate-pulse border-2 border-red-400"
                       >
                          <span className="w-2 h-2 bg-white rounded-full animate-ping absolute ml-[-4px] mt-[-4px]"></span>
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                          DỪNG KHẨN CẤP (STOP BATCH)
                        </button>
                   )}
                </div>

                {/* Workspace Content (Full Height, No Scroll on Main) */}
                <div className="flex-1 overflow-hidden relative">
                    <OutputSection 
                      project={activeProject}
                    />
                </div>
             </div>
           )}
        </main>
      </div>

      {/* --- SETTINGS MODAL --- */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4">
           <div className="bg-[#161b22] w-full max-w-4xl h-[80vh] rounded-xl border border-[#242c38] flex flex-col shadow-2xl overflow-hidden animate-[fadeIn_0.2s_ease-out]">
              {/* Modal Header */}
              <div className="p-4 border-b border-[#242c38] flex justify-between items-center bg-[#1c222b]">
                 <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400">
                       <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                    </div>
                    <div>
                       <h3 className="text-sm font-bold text-slate-200">Cài đặt hệ thống</h3>
                       <p className="text-[10px] text-slate-500">Quản lý kết nối và hành vi của AI</p>
                    </div>
                 </div>
                 <button onClick={() => setIsSettingsOpen(false)} className="text-slate-400 hover:text-white p-2">✕</button>
              </div>

              {/* Tabs */}
              <div className="flex border-b border-[#242c38] bg-[#161b22]">
                 <button 
                   onClick={() => setActiveSettingsTab('api')}
                   className={`px-6 py-3 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors ${activeSettingsTab === 'api' ? 'border-indigo-500 text-indigo-400 bg-[#1e232e]' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
                 >
                   API Configuration
                 </button>
                 <button 
                   onClick={() => setActiveSettingsTab('system')}
                   className={`px-6 py-3 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors ${activeSettingsTab === 'system' ? 'border-indigo-500 text-indigo-400 bg-[#1e232e]' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
                 >
                   System Instructions
                 </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-6 bg-[#0b0e14]">
                 
                 {/* TAB 1: API KEY */}
                 {activeSettingsTab === 'api' && (
                    <div className="space-y-6 max-w-2xl mx-auto">
                       {/* MODEL SELECT */}
                       <div className="p-4 rounded-lg bg-[#161b22] border border-[#242c38] space-y-2">
                          <label className="text-xs font-bold text-violet-400 uppercase tracking-wider flex justify-between">
                             <span>Chọn Model AI (AI Model)</span>
                          </label>
                          <select 
                             value={tempSelectedModel}
                             onChange={(e) => setTempSelectedModel(e.target.value)}
                             className="w-full bg-[#0b0e14] border border-[#242c38] rounded p-3 text-slate-200 text-sm outline-none focus:border-violet-500/50"
                          >
                             {AI_MODELS.map(m => (
                                 <option key={m.id} value={m.id}>{m.name}</option>
                             ))}
                          </select>
                          <p className="text-[10px] text-slate-500">
                             ⚠️ Các phiên bản <strong>Gemini 3 (Preview)</strong> sẽ tự động delay 15s để tránh lỗi Rate Limit.<br/>
                             ⚠️ Khuyên dùng <strong>Gemini 2.5 Flash</strong> cho tác vụ chạy Batch (Delay 5s).
                          </p>
                       </div>

                       {/* API KEYS */}
                       <div className="p-4 rounded-lg bg-[#161b22] border border-[#242c38] space-y-2">
                          <div className="flex justify-between items-center mb-1">
                              <label className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex justify-between items-center">
                                 <span>Google Gemini API Keys</span>
                              </label>
                              <div className="flex items-center gap-2">
                                  {apiKeys.length > 0 && <span className="text-emerald-500 bg-emerald-900/20 px-2 py-0.5 rounded text-[10px]">Key Saved</span>}
                                  <button 
                                      onClick={handleTestConnection}
                                      disabled={isTestingKey}
                                      className="px-3 py-1 bg-violet-700 hover:bg-violet-600 text-white text-[10px] font-bold uppercase rounded flex items-center gap-2 shadow-lg transition-colors disabled:opacity-50"
                                  >
                                      {isTestingKey ? <span className="w-2 h-2 rounded-full border border-white animate-spin"></span> : '⚡'}
                                      Test API
                                  </button>
                              </div>
                          </div>
                          
                          <textarea 
                             value={tempApiKeys}
                             onChange={(e) => setTempApiKeys(e.target.value)}
                             placeholder="Nhập API Key của bạn tại đây (Mỗi key một dòng)..."
                             className="w-full h-40 bg-[#0b0e14] border border-[#242c38] rounded p-3 text-slate-300 font-mono text-xs outline-none focus:border-emerald-500/50 resize-none"
                             spellCheck={false}
                          />
                          <p className="text-[10px] text-slate-500">
                             ⚠️ Key được lưu an toàn trong <strong>LocalStorage</strong> của trình duyệt này. Chúng không bao giờ được gửi đi đâu ngoài Google Server.
                          </p>
                          
                          {/* TEST STATUS MESSAGE */}
                          {testStatus && (
                              <div className={`mt-2 p-3 rounded text-xs font-mono border whitespace-pre-wrap ${testStatus.success ? 'bg-green-900/10 border-green-900 text-green-400' : 'bg-red-900/10 border-red-900 text-red-400'}`}>
                                  <strong>{testStatus.success ? 'SUCCESS' : 'FAILED'}:</strong> {testStatus.message}
                              </div>
                          )}
                       </div>
                    </div>
                 )}

                 {/* TAB 2: SYSTEM INSTRUCTIONS */}
                 {activeSettingsTab === 'system' && (
                    <div className="h-full flex flex-col">
                       <div className="flex items-center justify-between mb-4">
                          <label className="text-xs font-bold text-indigo-400 uppercase tracking-wider">System Prompt (Giọng văn & Quy tắc AI)</label>
                          <button onClick={() => setTempSystemInstruction(SYSTEM_INSTRUCTION)} className="text-[10px] text-slate-500 hover:text-indigo-400 underline">Reset về mặc định</button>
                       </div>
                       <div className="flex-1 relative">
                          <textarea 
                             value={tempSystemInstruction}
                             onChange={(e) => setTempSystemInstruction(e.target.value)}
                             className="w-full h-full bg-[#161b22] border border-[#242c38] rounded-lg p-6 text-slate-300 font-mono text-sm leading-relaxed outline-none focus:border-indigo-500/50 resize-none custom-scrollbar"
                             spellCheck={false}
                          />
                       </div>
                    </div>
                 )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 border-t border-[#242c38] bg-[#1c222b] flex justify-end gap-3">
                 <button onClick={() => setIsSettingsOpen(false)} className="px-4 py-2 text-slate-400 text-xs font-bold hover:text-white transition-colors">Hủy</button>
                 <button onClick={handleSaveSettings} className="px-6 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold uppercase rounded shadow-lg shadow-indigo-900/20 transition-all active:scale-95">
                    Lưu Cấu Hình
                 </button>
              </div>
           </div>
        </div>
      )}

    </div>
  );
}

export default App;
