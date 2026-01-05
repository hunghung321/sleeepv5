
import React, { useEffect, useRef } from 'react';
import { GenerationStatus, Project } from '../types';

interface OutputSectionProps {
  project: Project;
}

const OutputSection: React.FC<OutputSectionProps> = ({ project }) => {
  // --- LOGIC TÍNH TOÁN TRẠNG THÁI ---
  
  // Phase 1: Outline
  const isPhase1Running = project.status === GenerationStatus.ANALYZING;
  const isPhase1Done = !!project.outline || project.steps.length > 1;

  // Phase 2: Writing Chapters (Intro + 12 Chapters + Outro = 14 steps)
  const isPhase2Running = project.status === GenerationStatus.WRITING;
  
  // Total expected parts: 1 (Intro) + 12 (Chapters) + 1 (Outro) = 14
  const totalParts = 14;
  
  // Count how many of these parts are fully completed (not "Writing...")
  // We check for Intro, Outro, and Chapter titles.
  const completedParts = Math.max(0, project.steps.filter(s => 
      (s.id.startsWith('step-ch') || s.id.startsWith('step-intro') || s.id.startsWith('step-outro')) 
      && !s.title.includes('Đang viết')
  ).length);

  const phase2Progress = Math.min(100, (completedParts / totalParts) * 100);
  const isPhase2Done = completedParts >= totalParts;

  // Display text helper
  const getCurrentAction = () => {
      const activeStep = project.steps[project.steps.length - 1];
      if (activeStep?.title.includes('Intro')) return 'Writing Intro...';
      if (activeStep?.title.includes('Outro')) return 'Writing Outro...';
      return `Writing Part ${completedParts + 1}/${totalParts}...`;
  };

  return (
    <div className="flex flex-col h-full bg-[#0b0e14] overflow-hidden">
      
      {/* --- TOP SECTION: LIVE PROGRESS TRACKER --- */}
      <div className="shrink-0 bg-[#0f1219] border-b border-[#1e232e] p-6 shadow-xl z-10">
          <div className="max-w-6xl mx-auto">
             {/* Header */}
             <div className="flex justify-between items-center mb-5">
                <div className="flex items-center gap-3">
                   <div className={`w-2.5 h-2.5 rounded-full ${project.status === GenerationStatus.COMPLETED ? 'bg-emerald-500' : 'bg-indigo-500 animate-pulse'}`}></div>
                   <h3 className="text-sm font-bold text-slate-200 uppercase tracking-widest">
                      Live Process Monitor
                   </h3>
                </div>
                <div className="text-[10px] font-mono text-slate-500 bg-[#161b22] px-2 py-1 rounded border border-[#242c38]">
                   ID: {project.id}
                </div>
             </div>

             {/* 2-PHASE CARDS (Changed from 3) */}
             <div className="grid grid-cols-2 gap-4">
                
                {/* PHASE 1: CREATING OUTLINE */}
                <div className={`relative p-4 rounded-lg border flex flex-col justify-between h-28 transition-all duration-300 ${
                    isPhase1Running ? 'bg-indigo-900/10 border-indigo-500 ring-1 ring-indigo-500/50' : 
                    isPhase1Done ? 'bg-[#161b22] border-emerald-900/50' : 
                    'bg-[#161b22]/50 border-[#242c38] opacity-40'
                }`}>
                   <div className="flex justify-between items-start">
                      <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Phase 1</span>
                      {isPhase1Running && <span className="text-indigo-400 animate-spin">⟳</span>}
                      {isPhase1Done && <span className="text-emerald-500">✓</span>}
                   </div>
                   <div>
                      <h4 className={`text-sm font-bold mb-1 ${isPhase1Running ? 'text-indigo-300' : 'text-slate-200'}`}>Creating Outline</h4>
                      <p className="text-[10px] text-slate-500">Analyzing topic & structure</p>
                   </div>
                   {isPhase1Running && <div className="h-1 w-full bg-indigo-900/30 mt-2 rounded-full overflow-hidden"><div className="h-full bg-indigo-500 w-2/3 animate-[shimmer_1.5s_infinite]"></div></div>}
                </div>

                {/* PHASE 2: WRITING CHAPTERS */}
                <div className={`relative p-4 rounded-lg border flex flex-col justify-between h-28 transition-all duration-300 ${
                    isPhase2Running ? 'bg-indigo-900/10 border-indigo-500 ring-1 ring-indigo-500/50' : 
                    isPhase2Done ? 'bg-[#161b22] border-emerald-900/50' : 
                    'bg-[#161b22]/50 border-[#242c38] opacity-40'
                }`}>
                   <div className="flex justify-between items-start">
                      <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Phase 2</span>
                      <span className="text-[10px] font-mono text-slate-300 bg-[#0b0e14] px-1.5 py-0.5 rounded border border-[#242c38]">
                        {completedParts}/{totalParts}
                      </span>
                   </div>
                   <div>
                      <h4 className={`text-sm font-bold mb-1 ${isPhase2Running ? 'text-indigo-300' : 'text-slate-200'}`}>Writing Script</h4>
                      <div className="w-full h-1.5 bg-[#0b0e14] rounded-full overflow-hidden border border-[#242c38] mt-1">
                         <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-500" style={{ width: `${phase2Progress}%` }}></div>
                      </div>
                   </div>
                   <p className="text-[10px] text-slate-500 truncate mt-1">
                      {isPhase2Running ? getCurrentAction() : 'Content generation'}
                   </p>
                </div>

             </div>
          </div>
      </div>

      {/* --- BOTTOM SECTION: CONSOLE LOG (Terminal) --- */}
      <div className="flex-1 bg-black relative flex flex-col min-h-0 border-t border-[#242c38]">
         {/* Terminal Toolbar */}
         <div className="absolute top-0 left-0 right-0 bg-[#050608]/95 backdrop-blur border-b border-[#1e232e] px-4 py-1.5 flex justify-between items-center z-20">
            <div className="flex items-center gap-2">
               <div className="flex gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-red-500/20 border border-red-500/50"></div>
                  <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/20 border border-yellow-500/50"></div>
                  <div className="w-2.5 h-2.5 rounded-full bg-green-500/20 border border-green-500/50"></div>
               </div>
               <span className="ml-2 text-[10px] font-mono text-slate-500">sleepy_script_cli — 80x24</span>
            </div>
            <div className="flex items-center gap-2">
                <span className={`w-1.5 h-1.5 rounded-full ${project.status === GenerationStatus.COMPLETED ? 'bg-slate-600' : 'bg-green-500 animate-pulse'}`}></span>
                <span className="text-[10px] font-mono text-slate-500 uppercase">{project.status}</span>
            </div>
         </div>

         {/* Actual Log Content */}
         <LiveTerminal steps={project.steps} status={project.status} />
      </div>
    </div>
  );
};

// Sub-component for the auto-scrolling terminal
const LiveTerminal: React.FC<{ steps: any[], status: string }> = ({ steps, status }) => {
   const bottomRef = useRef<HTMLDivElement>(null);
   const lastStep = steps.length > 0 ? steps[steps.length - 1] : null;
   
   // Auto scroll logic: Only scroll if we are actively generating or just finished a step
   useEffect(() => {
      if (bottomRef.current) {
         bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
   }, [steps.length, lastStep?.content, status]);

   return (
      <div className="flex-1 overflow-y-auto p-6 pt-10 font-mono text-xs md:text-sm leading-relaxed text-indigo-100/80 custom-scrollbar selection:bg-indigo-500/30 selection:text-white bg-black">
         {/* System Boot Message */}
         <div className="mb-4 text-slate-500 select-none">
            <p>Last login: {new Date().toLocaleDateString()} on ttys001</p>
            <p className="mt-1">
               <span className="text-emerald-500 font-bold">system@ai-node</span>
               <span className="text-slate-400">:</span>
               <span className="text-blue-400">~/projects</span>
               <span className="text-slate-400">$</span> ./run_generation.sh --verbose
            </p>
         </div>

         {/* Logs of Completed Steps */}
         {steps.slice(0, -1).map((step, idx) => (
            <div key={idx} className="mb-1 opacity-60 hover:opacity-100 transition-opacity">
               <span className="text-emerald-500">[DONE]</span> 
               <span className="text-slate-500 mx-2">{new Date().toLocaleTimeString().split(' ')[0]}</span> 
               <span className="text-slate-300">{step.title}</span>
            </div>
         ))}

         {/* Active Step (The Streaming Part) */}
         {lastStep && (
            <div className="mt-4 pb-4 border-l-2 border-indigo-500/30 pl-4 ml-1">
               <div className="text-yellow-400 font-bold mb-2">
                  &gt;&gt; {status === GenerationStatus.COMPLETED ? 'OUTPUT_BUFFER' : 'STREAMING_BUFFER'}: {lastStep.title}
               </div>
               <div className="whitespace-pre-wrap text-slate-200">
                  {lastStep.content}
                  {status !== GenerationStatus.COMPLETED && (
                     <span className="inline-block w-2 h-4 bg-indigo-500 animate-pulse ml-1 align-middle"></span>
                  )}
               </div>
            </div>
         )}
         
         {/* Completion Message */}
         {status === GenerationStatus.COMPLETED && (
            <div className="mt-6 mb-10">
               <span className="text-emerald-500 font-bold">Process finished with exit code 0.</span>
               <div className="mt-2 text-slate-600">
                  <span className="text-emerald-500 font-bold">system@ai-node</span>
                  <span className="text-slate-400">:</span>
                  <span className="text-blue-400">~/projects</span>
                  <span className="text-slate-400">$</span> <span className="animate-pulse">_</span>
               </div>
            </div>
         )}

         {/* Anchor for Auto-scroll */}
         <div ref={bottomRef} className="h-4" />
      </div>
   );
};

export default OutputSection;
