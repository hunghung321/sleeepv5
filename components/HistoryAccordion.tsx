
import React, { useState, useMemo, useEffect } from 'react';
import { Project, GenerationStatus } from '../types';
import JSZip from 'jszip';

interface HistoryAccordionProps {
  projects: Project[];
  onExportFull: (project: Project) => void;
  onDownloadStep: (title: string, content: string) => void;
  onClearAll: () => void;
}

const HistoryAccordion: React.FC<HistoryAccordionProps> = ({ 
  projects, 
  onExportFull, 
  onDownloadStep,
  onClearAll 
}) => {
  // Store expanded project IDs
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [isZipping, setIsZipping] = useState(false);

  // Sort projects: Newest first
  const sortedProjects = useMemo(() => {
    return [...projects].sort((a, b) => b.createdAt - a.createdAt);
  }, [projects]);

  // Expand/Collapse Logic
  const toggleExpand = (id: string) => {
    const newSet = new Set(expandedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setExpandedIds(newSet);
  };

  const handleExpandAll = () => {
    const allIds = new Set(projects.map(p => p.id));
    setExpandedIds(allIds);
  };

  const handleCollapseAll = () => {
    setExpandedIds(new Set());
  };

  // Helper: Count words
  const countWords = (text: string) => {
    if (!text) return 0;
    return text.trim().split(/\s+/).length;
  };

  const getTotalWordCount = (project: Project) => {
    return project.steps.reduce((acc, step) => acc + countWords(step.content), 0);
  };

  // --- ZIP LOGIC ---
  const handleDownloadZip = async () => {
    if (projects.length === 0) return;
    
    setIsZipping(true);
    const zip = new JSZip();
    const mainFolder = zip.folder(`SleepyScript_Batch_${new Date().toISOString().split('T')[0]}`);
    
    // Generate content for each project
    projects.forEach(p => {
        const safeTitle = p.input.topic.replace(/[^a-z0-9]/gi, '_').substring(0, 40);
        const folder = mainFolder?.folder(safeTitle);
        
        if (folder) {
            // 1. Generate Full Text
            let content = `TOPIC: ${p.input.topic}\n\n`;
            content += `========================================\n`;
            content += `GENERATED ON: ${new Date(p.createdAt).toLocaleString()}\n`;
            content += `========================================\n\n`;
    
            // REMOVED: Duplicate Outline Block
            // The outline is already in the steps list as "✅ Dàn Ý Chi Tiết"
    
            p.steps.forEach(step => {
                content += `\n----------------------------------------\n`;
                content += `>>> ${step.title.toUpperCase()} <<<\n`;
                content += `----------------------------------------\n`;
                content += `${step.content}\n`;
            });

            folder.file(`${safeTitle}_Full_Script.txt`, content);
        }
    });

    try {
        const content = await zip.generateAsync({ type: "blob" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(content);
        link.download = `SleepyScript_Export_${projects.length}_Items.zip`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } catch (e) {
        alert("Lỗi khi tạo file ZIP: " + e);
    } finally {
        setIsZipping(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-4 mb-12 animate-[fadeIn_0.3s_ease-out]">
      
      {/* 1. GLOBAL CONTROL BAR */}
      <div className="flex items-center justify-between bg-[#161b22] px-4 py-3 rounded-lg border border-[#242c38] shadow-sm">
         <div className="flex items-center gap-2">
            <span className="text-emerald-400 text-lg">📚</span>
            <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider">
               Lịch sử ({projects.length})
            </h3>
         </div>
         
         <div className="flex items-center gap-3">
            <div className="flex bg-[#0b0e14] rounded-md border border-[#242c38] p-1">
               <button 
                  onClick={handleExpandAll}
                  className="px-3 py-1 text-[10px] font-bold text-slate-400 hover:text-indigo-400 hover:bg-[#1e232e] rounded transition-colors uppercase"
               >
                  Mở rộng tất cả
               </button>
               <div className="w-[1px] bg-[#242c38] my-0.5"></div>
               <button 
                  onClick={handleCollapseAll}
                  className="px-3 py-1 text-[10px] font-bold text-slate-400 hover:text-indigo-400 hover:bg-[#1e232e] rounded transition-colors uppercase"
               >
                  Thu gọn tất cả
               </button>
            </div>

            <button 
               onClick={onClearAll}
               className="px-3 py-1.5 text-[10px] font-bold text-slate-500 hover:text-red-400 hover:bg-red-900/10 border border-transparent hover:border-red-900/30 rounded transition-colors uppercase"
            >
               Clear All
            </button>

             {/* DOWNLOAD ZIP BUTTON */}
             <button 
               onClick={handleDownloadZip}
               disabled={isZipping || projects.length === 0}
               className="ml-2 px-4 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold uppercase rounded shadow-lg shadow-emerald-900/20 transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:scale-100 flex items-center gap-2"
            >
               {isZipping ? (
                   <>
                     <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                     Zipping...
                   </>
               ) : (
                   <>
                     <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                     Tải toàn bộ (.ZIP)
                   </>
               )}
            </button>
         </div>
      </div>

      {/* 2. LIST OF ACCORDION ITEMS */}
      <div className="flex flex-col gap-3">
         {sortedProjects.map((p) => {
            const isExpanded = expandedIds.has(p.id);
            const totalWords = getTotalWordCount(p);

            return (
               <div 
                  key={p.id} 
                  className={`bg-[#161b22] border rounded-lg transition-all duration-300 overflow-hidden shadow-lg ${
                     isExpanded ? 'border-indigo-500/50 ring-1 ring-indigo-500/20' : 'border-[#242c38] hover:border-slate-600'
                  }`}
               >
                  {/* HEADER */}
                  <div 
                     onClick={() => toggleExpand(p.id)}
                     className="px-6 py-4 flex items-center justify-between cursor-pointer select-none bg-gradient-to-r from-[#161b22] to-[#1c222b] hover:from-[#1c222b] hover:to-[#222933]"
                  >
                     <div className="flex items-center gap-4 flex-1 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-emerald-900/20 text-emerald-500 flex items-center justify-center shrink-0 border border-emerald-900/30">
                           <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                        </div>
                        <div className="flex flex-col min-w-0">
                           <h4 className="text-sm font-bold text-slate-200 truncate pr-4">{p.input.topic}</h4>
                           <div className="flex items-center gap-3 text-[10px] text-slate-500 font-mono mt-0.5">
                              <span>ID: {p.id.split('-').pop()}</span>
                              <span>•</span>
                              <span>{totalWords.toLocaleString()} từ</span>
                              <span>•</span>
                              <span className="text-emerald-400 font-bold uppercase">Done</span>
                           </div>
                        </div>
                     </div>

                     <div className="flex items-center gap-4 shrink-0">
                        <button 
                           onClick={(e) => { e.stopPropagation(); onExportFull(p); }}
                           className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold uppercase rounded shadow-lg shadow-indigo-900/20 transition-all hover:scale-105 active:scale-95"
                        >
                           <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                           Export Full
                        </button>
                        
                        <div className={`transition-transform duration-300 text-slate-500 ${isExpanded ? 'rotate-180' : 'rotate-0'}`}>
                           <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                        </div>
                     </div>
                  </div>

                  {/* BODY (COLLAPSIBLE) */}
                  {isExpanded && (
                     <div className="border-t border-[#242c38] bg-[#0b0e14]/50 animate-[fadeIn_0.2s_ease-out]">
                        <div className="p-2 space-y-1">
                           {/* Step List */}
                           {p.steps.map((step, idx) => (
                              <div key={idx} className="flex items-center justify-between px-4 py-2 hover:bg-[#1e232e] rounded group transition-colors">
                                 <div className="flex items-center gap-3 overflow-hidden">
                                    <span className="text-indigo-400 shrink-0">
                                       <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
                                    </span>
                                    <span className="text-xs text-slate-300 truncate font-medium">{step.title.replace('✅ ', '')}</span>
                                    <span className="text-[10px] text-slate-600 font-mono bg-[#0b0e14] px-1.5 rounded border border-[#242c38]">
                                       {countWords(step.content)} words
                                    </span>
                                 </div>
                                 
                                 <button 
                                    onClick={() => onDownloadStep(step.title, step.content)}
                                    className="p-1.5 text-slate-500 hover:text-white hover:bg-indigo-600 rounded transition-all opacity-0 group-hover:opacity-100"
                                    title="Tải riêng phần này"
                                 >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                                 </button>
                              </div>
                           ))}
                        </div>
                     </div>
                  )}
               </div>
            );
         })}
      </div>
    </div>
  );
};

export default HistoryAccordion;
