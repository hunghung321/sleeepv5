
import React, { useState, useEffect, useRef } from 'react';
import { ScriptInput, Project, GenerationStatus } from '../types';
import { IDEA_GENERATION_PROMPT_TEMPLATE } from '../constants';
import { createChatSession, sendMessageStream } from '../services/geminiService';

interface InputSectionProps {
  manualInput: ScriptInput;
  onManualChange: (field: keyof ScriptInput, value: string) => void;
  onAddManual: () => void;
  projects: Project[];
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onRemoveProject: (id: string) => void;
  onAddFiles: (inputs: ScriptInput[]) => void;
  isBatchRunning: boolean;
  onStartBatch: (specificIds?: string[]) => void;
  onStopBatch: () => void;
  apiKeys: string[];
  onApiKeysChange: (keys: string[]) => void;
  selectedModel: string; 
}

const AUTO_RUN_KEY = 'sleepy_script_auto_run';
const LIST_IMPORT_KEY = 'sleepy_script_list_import';

const InputSection: React.FC<InputSectionProps> = ({ 
  manualInput,
  onManualChange,
  onAddManual,
  projects,
  activeProjectId,
  onSelectProject,
  onRemoveProject,
  onAddFiles,
  isBatchRunning,
  onStartBatch,
  onStopBatch,
  apiKeys,
  onApiKeysChange,
  selectedModel
}) => {
  const [activeTab, setActiveTab] = useState<'queue' | 'history'>('queue');
  const [selectedProjectIds, setSelectedProjectIds] = useState<Set<string>>(new Set());
  
  // Automation & Import Settings
  const [isAutoRun, setIsAutoRun] = useState<boolean>(true); 
  const [isListImport, setIsListImport] = useState<boolean>(true); 
  const [isGeneratingIdeas, setIsGeneratingIdeas] = useState<boolean>(false);
  
  // Auto Idea Settings
  const [isIdeaModalOpen, setIsIdeaModalOpen] = useState(false);
  const [ideaCount, setIdeaCount] = useState(10);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // --- INITIALIZATION ---
  useEffect(() => {
    const savedAutoRun = localStorage.getItem(AUTO_RUN_KEY);
    const savedListImport = localStorage.getItem(LIST_IMPORT_KEY);

    if (savedAutoRun !== null) setIsAutoRun(savedAutoRun === 'true');
    if (savedListImport !== null) setIsListImport(savedListImport === 'true');
  }, []);

  // Save Toggles
  const toggleAutoRun = () => {
      const newValue = !isAutoRun;
      setIsAutoRun(newValue);
      localStorage.setItem(AUTO_RUN_KEY, String(newValue));
  };

  const toggleListImport = () => {
      const newValue = !isListImport;
      setIsListImport(newValue);
      localStorage.setItem(LIST_IMPORT_KEY, String(newValue));
  };

  // --- IDEA GENERATION ---
  
  const handleOpenIdeaModal = () => {
      setIsIdeaModalOpen(true);
  };

  const confirmGenerateIdeas = async () => {
    setIsIdeaModalOpen(false);
    setIsGeneratingIdeas(true);
    try {
        const apiKey = apiKeys.length > 0 ? apiKeys[0] : undefined;
        // Inject count into the template
        const prompt = IDEA_GENERATION_PROMPT_TEMPLATE.replace('{COUNT}', ideaCount.toString());
        // Pass selectedModel here
        const chat = createChatSession(apiKey, " ", selectedModel); 
        let fullText = "";
        await sendMessageStream(chat, prompt, (chunk) => fullText += chunk);
        const lines = fullText.split(/\r?\n/).filter(line => line.trim().length > 0);
        
        if (lines.length > 0) {
            const newInputs: ScriptInput[] = lines.map(line => ({
                topic: line.trim(),
                specialRequests: "",
                transcript: ""
            }));
            
            onAddFiles(newInputs);
            if (isAutoRun) {
                setTimeout(() => { onStartBatch(); }, 100);
            }
        }
    } catch (e: any) {
        alert("Lỗi khi tạo ý tưởng: " + e.message);
    } finally {
        setIsGeneratingIdeas(false);
    }
  };


  // --- GENERIC HANDLERS ---
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files) as File[];
      const newInputs: ScriptInput[] = [];

      for (const file of files) {
        try {
          const text = await file.text();

          if (isListImport) {
             const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
             lines.forEach(line => {
                newInputs.push({ 
                    topic: line.trim(), 
                    specialRequests: "", 
                    transcript: "" 
                });
             });
          } else {
             const topic = file.name.replace(/\.[^/.]+$/, "");
             newInputs.push({ 
                 topic: topic, 
                 specialRequests: "", 
                 transcript: text 
             });
          }
        } catch (err) { console.error(err); }
      }

      if (newInputs.length > 0) {
        onAddFiles(newInputs);
        if (fileInputRef.current) fileInputRef.current.value = '';

        if (isAutoRun) {
            setTimeout(() => { onStartBatch(); }, 100);
        }
      }
    }
  };

  const toggleSelectAll = () => {
    // Select all projects visible in the current tab
    if (selectedProjectIds.size === filteredProjects.length && filteredProjects.length > 0) {
      setSelectedProjectIds(new Set());
    } else {
      setSelectedProjectIds(new Set(filteredProjects.map(p => p.id)));
    }
  };

  const toggleSelectOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newSet = new Set(selectedProjectIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedProjectIds(newSet);
  };
  
  const handleSingleDelete = (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      onRemoveProject(id);
      // Remove from selection if selected
      if (selectedProjectIds.has(id)) {
          const newSet = new Set(selectedProjectIds);
          newSet.delete(id);
          setSelectedProjectIds(newSet);
      }
  };

  const handleBulkDelete = () => {
    if (window.confirm(`Xóa ${selectedProjectIds.size} dự án đã chọn?`)) {
      selectedProjectIds.forEach(id => onRemoveProject(id));
      setSelectedProjectIds(new Set());
    }
  };

  // --- DOWNLOAD HELPERS ---
  const localDownloadScript = (e: React.MouseEvent, p: Project) => {
    e.stopPropagation();
    let content = `TOPIC: ${p.input.topic}\n\n`;
    content += `========================================\n`;
    content += `GENERATED ON: ${new Date(p.createdAt).toLocaleString()}\n`;
    content += `========================================\n\n`;

    // Add outline and chapters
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
  
  // LOGIC FILTER MỚI: QUEUE TAB HIỆN TẤT CẢ
  const filteredProjects = activeTab === 'queue' 
      ? projects // Show ALL projects in Queue tab so they don't disappear
      : projects.filter(p => p.status === GenerationStatus.COMPLETED || p.status === GenerationStatus.ERROR);

  return (
    <div className="flex flex-col h-full">
      {/* 1. SECTION: DATA INPUT */}
      <div className="p-4 flex flex-col gap-4 border-b border-[#1e232e]">
        {/* Header Title */}
        <div className="flex items-center justify-between">
           <div className="flex items-center gap-2 text-slate-100 font-semibold uppercase text-xs tracking-wider">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              NHẬP DỮ LIỆU
           </div>
           
           {/* REMOVED TEMPLATE MANAGER BUTTON */}
        </div>

        {/* Inline Manual Input */}
        <div className="flex gap-2">
            <input 
              type="text" 
              placeholder="Tên chủ đề (Topic)..." 
              value={manualInput.topic}
              onChange={(e) => onManualChange('topic', e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && onAddManual()}
              className="flex-1 bg-[#0b0e14] border border-[#242c38] rounded p-2 text-sm text-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none placeholder-slate-600"
            />
            <button 
              onClick={onAddManual}
              disabled={!manualInput.topic}
              className="px-4 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold uppercase rounded transition-colors flex items-center gap-1 shadow-lg shadow-emerald-900/20"
              title="Thêm vào hàng chờ"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add
            </button>
        </div>
        
        {/* Dropzone */}
        <div className="relative group cursor-pointer">
           <input 
             ref={fileInputRef}
             type="file" multiple accept=".txt,.md,.json" 
             onChange={handleFileChange}
             className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
           />
           <div className="h-28 rounded-lg border-2 border-dashed border-[#242c38] bg-[#12161f] hover:bg-[#161b24] hover:border-indigo-500/50 flex flex-col items-center justify-center gap-2 transition-all">
               <div className="w-8 h-8 rounded-full bg-[#1e232e] flex items-center justify-center text-indigo-400">
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
               </div>
               <div className="text-center px-4">
                  <p className="text-xs font-bold text-slate-300">
                    Kéo thả file <span className="text-indigo-400">ideas.txt</span>
                  </p>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Mỗi dòng một chủ đề để nhập hàng loạt
                  </p>
               </div>
           </div>
        </div>

        {/* Toggles */}
        <div className="flex gap-2">
             <button 
                onClick={toggleListImport}
                className={`flex-1 flex items-center justify-center gap-2 px-2 py-1.5 rounded border transition-all ${isListImport ? 'bg-indigo-900/20 border-indigo-500/50 text-indigo-300' : 'bg-[#161b22] border-[#242c38] text-slate-500 hover:text-slate-300'}`}
             >
                <div className={`w-6 h-3 rounded-full relative transition-colors ${isListImport ? 'bg-indigo-500' : 'bg-slate-600'}`}>
                    <div className={`absolute top-0.5 w-2 h-2 bg-white rounded-full transition-transform ${isListImport ? 'left-3.5' : 'left-0.5'}`} style={{ left: isListImport ? '14px' : '2px' }}></div>
                </div>
                <span className="text-[9px] font-bold uppercase truncate">Line-by-Line</span>
             </button>

             <button 
                onClick={toggleAutoRun}
                className={`flex-1 flex items-center justify-center gap-2 px-2 py-1.5 rounded border transition-all ${isAutoRun ? 'bg-emerald-900/20 border-emerald-500/50 text-emerald-300' : 'bg-[#161b22] border-[#242c38] text-slate-500 hover:text-slate-300'}`}
             >
                <div className={`w-6 h-3 rounded-full relative transition-colors ${isAutoRun ? 'bg-emerald-500' : 'bg-slate-600'}`}>
                    <div className={`absolute top-0.5 w-2 h-2 bg-white rounded-full transition-transform ${isAutoRun ? 'left-3.5' : 'left-0.5'}`} style={{ left: isAutoRun ? '14px' : '2px' }}></div>
                </div>
                <span className="text-[9px] font-bold uppercase truncate">Auto-Run</span>
             </button>
        </div>

        {/* Auto Ideas Button */}
        <div className="mt-1">
           <button 
             onClick={handleOpenIdeaModal}
             disabled={isGeneratingIdeas}
             className="w-full py-3 bg-violet-700 hover:bg-violet-600 text-white text-xs font-bold uppercase rounded transition-colors shadow-lg shadow-violet-900/20 flex flex-row items-center justify-center gap-2 disabled:opacity-50"
             title="Tự động tạo ý tưởng"
           >
             {isGeneratingIdeas ? <span className="animate-spin">🌀</span> : <span className="text-lg">✨</span>}
             <span>Auto Generate Ideas</span>
           </button>
        </div>
      </div>

      {/* 2. SECTION: QUEUE / HISTORY TABS */}
      <div className="flex border-b border-[#1e232e]">
         <button 
           onClick={() => setActiveTab('queue')}
           className={`flex-1 py-3 text-xs font-bold uppercase text-center border-b-2 transition-colors ${activeTab === 'queue' ? 'border-indigo-500 text-indigo-400 bg-[#161b22]' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
         >
           DANH SÁCH (ALL) ({projects.length})
         </button>
         <button 
           onClick={() => setActiveTab('history')}
           className={`flex-1 py-3 text-xs font-bold uppercase text-center border-b-2 transition-colors ${activeTab === 'history' ? 'border-indigo-500 text-indigo-400 bg-[#161b22]' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
         >
           ĐÃ XONG ({projects.filter(p => p.status === GenerationStatus.COMPLETED || p.status === GenerationStatus.ERROR).length})
         </button>
      </div>

      {/* 3. SECTION: BULK ACTIONS */}
      <div className="bg-[#12161f] border-b border-[#1e232e] px-4 py-2 flex items-center gap-3">
         {/* SELECT ALL */}
         <div className="flex items-center gap-2 cursor-pointer select-none group" onClick={toggleSelectAll}>
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-all ${filteredProjects.length > 0 && selectedProjectIds.size === filteredProjects.length ? 'bg-indigo-600 border-indigo-600' : 'bg-[#0b0e14] border-[#242c38] group-hover:border-slate-500'}`}>
                 {filteredProjects.length > 0 && selectedProjectIds.size === filteredProjects.length && <svg className="text-white w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
            </div>
            <span className="text-[10px] font-bold text-slate-400 group-hover:text-slate-200">ALL</span>
         </div>
         
         <div className="h-4 w-[1px] bg-[#242c38]"></div>
         
         {/* DELETE SELECTED */}
         <button 
           onClick={handleBulkDelete}
           disabled={selectedProjectIds.size === 0}
           className="text-[10px] font-bold text-slate-500 hover:text-red-400 disabled:opacity-30 disabled:hover:text-slate-500 uppercase transition-colors"
         >
           XÓA ({selectedProjectIds.size})
         </button>
         
         {/* RUN SELECTED / STOP */}
         {isBatchRunning ? (
            <button 
                onClick={onStopBatch}
                className="text-[10px] font-bold text-red-500 hover:text-red-400 uppercase transition-colors flex items-center gap-1 animate-pulse ml-auto"
            >
                <span className="w-2 h-2 bg-red-500 rounded-sm"></span>
                DỪNG LẠI
            </button>
         ) : (
            <button 
                onClick={() => {
                   if (selectedProjectIds.size > 0) onStartBatch(Array.from(selectedProjectIds));
                   else onStartBatch();
                }}
                disabled={projects.filter(p => p.status === GenerationStatus.PENDING).length === 0}
                className="text-[10px] font-bold text-slate-500 hover:text-green-400 disabled:opacity-30 disabled:hover:text-slate-500 uppercase transition-colors ml-auto"
            >
                {selectedProjectIds.size > 0 ? `CHẠY (${selectedProjectIds.size})` : 'CHẠY (ALL)'}
            </button>
         )}
      </div>

      {/* 4. SECTION: LIST */}
      <div className="flex-1 overflow-y-auto bg-[#0b0e14]">
         {filteredProjects.length === 0 ? (
           <div className="flex flex-col items-center justify-center h-32 text-slate-600 mt-10">
              <span className="text-xs italic">{activeTab === 'queue' ? 'Hàng chờ trống' : 'Lịch sử trống'}</span>
           </div>
         ) : (
           <div className="divide-y divide-[#1e232e]">
             {filteredProjects.map(p => {
                // Check processing status for UI
                const isProcessing = [
                    GenerationStatus.INITIALIZING,
                    GenerationStatus.ANALYZING,
                    GenerationStatus.WRITING,
                    GenerationStatus.WAITING_FOR_CONTINUE
                ].includes(p.status);

                return (
                   <div 
                     key={p.id}
                     onClick={() => onSelectProject(p.id)}
                     className={`group flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-[#161b22] transition-colors ${
                        activeProjectId === p.id ? 'bg-[#161b22] border-l-2 border-indigo-500' : 'border-l-2 border-transparent'
                     } ${isProcessing ? 'bg-yellow-900/10' : ''}`}
                   >
                     {/* Selection Checkbox (Visible in Queue) */}
                     {activeTab === 'queue' && (
                        <div onClick={(e) => toggleSelectOne(p.id, e)} className="shrink-0 p-1 -ml-1 hover:bg-slate-800/50 rounded cursor-pointer">
                            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors ${selectedProjectIds.has(p.id) ? 'bg-indigo-600 border-indigo-600' : 'bg-[#0b0e14] border-[#242c38] hover:border-slate-500'}`}>
                            {selectedProjectIds.has(p.id) && <svg className="text-white w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                            </div>
                        </div>
                     )}

                     {/* Info */}
                     <div className="flex-1 min-w-0">
                        <p className={`text-xs font-medium truncate ${activeProjectId === p.id ? 'text-indigo-200' : 'text-slate-300'}`}>{p.input.topic}</p>
                        <p className="text-[10px] text-slate-600 truncate">{new Date(p.createdAt).toLocaleTimeString()}</p>
                     </div>

                     {/* STATUS BADGE */}
                     <div className="shrink-0 flex flex-col items-end gap-1 min-w-[70px] text-right">
                        {p.status === GenerationStatus.PENDING && (
                            <span className="text-[10px] font-bold text-slate-500 bg-slate-800 px-1.5 py-0.5 rounded">
                                CHỜ
                            </span>
                        )}
                        
                        {(p.status === GenerationStatus.COMPLETED) && (
                            <div className="flex items-center gap-1 text-emerald-400">
                                <span className="text-[10px] font-bold">ĐÃ XONG</span>
                                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                            </div>
                        )}

                        {(p.status === GenerationStatus.ERROR) && (
                            <span className="text-[10px] font-bold text-red-400 bg-red-900/20 px-1.5 py-0.5 rounded">
                                LỖI
                            </span>
                        )}

                        {isProcessing && (
                            <div className="flex items-center gap-1 text-yellow-400">
                                 <span className="animate-spin text-xs">⟳</span>
                                 <span className="text-[10px] font-bold animate-pulse">ĐANG CHẠY...</span>
                            </div>
                        )}
                     </div>

                     {/* ACTION BUTTONS */}
                     <div className="flex items-center gap-1 shrink-0">
                         {/* NEW DOWNLOAD BUTTON - ONLY IF COMPLETED */}
                         {p.status === GenerationStatus.COMPLETED && (
                             <button
                                onClick={(e) => localDownloadScript(e, p)}
                                className="w-6 h-6 rounded bg-transparent text-slate-600 hover:text-emerald-400 hover:bg-[#2c3340] flex items-center justify-center transition-all"
                                title="Tải FULL Kịch bản (TXT)"
                             >
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                             </button>
                         )}

                         {/* Single Delete Button (Always Visible in Queue, on Hover in History) */}
                         <button
                            onClick={(e) => handleSingleDelete(p.id, e)}
                            className={`w-6 h-6 rounded bg-transparent text-slate-600 hover:text-red-400 hover:bg-[#2c3340] flex items-center justify-center transition-all ${activeTab === 'queue' ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                            title="Xóa"
                         >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                         </button>
                     </div>
                   </div>
                );
             })}
           </div>
         )}
      </div>

      {/* AUTO IDEAS SETTINGS MODAL */}
      {isIdeaModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/80 flex items-center justify-center p-4 animate-[fadeIn_0.2s_ease-out]">
            <div className="bg-[#161b22] w-full max-w-sm rounded-xl border border-[#242c38] shadow-2xl p-6">
                <h3 className="text-lg font-bold text-slate-100 mb-1 flex items-center gap-2">
                    <span className="text-violet-400">✨</span> Tạo ý tưởng tự động
                </h3>
                <p className="text-xs text-slate-500 mb-6">AI sẽ phân tích xu hướng và tạo danh sách chủ đề phù hợp với kênh của bạn.</p>
                
                <div className="space-y-4">
                    <div className="flex justify-between items-center text-sm font-bold text-slate-300">
                        <label>Số lượng ý tưởng:</label>
                        <span className="text-indigo-400 bg-indigo-900/20 px-2 py-0.5 rounded border border-indigo-500/30">{ideaCount}</span>
                    </div>
                    <input 
                        type="range" 
                        min="5" 
                        max="50" 
                        step="5"
                        value={ideaCount} 
                        onChange={(e) => setIdeaCount(Number(e.target.value))}
                        className="w-full h-2 bg-[#0b0e14] rounded-lg appearance-none cursor-pointer accent-indigo-500 hover:accent-indigo-400"
                    />
                    <div className="flex justify-between text-[10px] text-slate-600 font-mono">
                        <span>5</span>
                        <span>50</span>
                    </div>
                </div>

                <div className="flex gap-3 mt-8">
                    <button 
                        onClick={() => setIsIdeaModalOpen(false)}
                        className="flex-1 py-2 rounded text-xs font-bold text-slate-400 hover:text-white hover:bg-[#2c3340] transition-colors"
                    >
                        Hủy bỏ
                    </button>
                    <button 
                        onClick={confirmGenerateIdeas}
                        className="flex-1 py-2 rounded bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold uppercase shadow-lg shadow-violet-900/30 transition-all active:scale-95"
                    >
                        Bắt đầu tạo
                    </button>
                </div>
            </div>
        </div>
      )}
      
      {/* REMOVED TEMPLATE SETTINGS MODAL */}
    </div>
  );
};

export default InputSection;
