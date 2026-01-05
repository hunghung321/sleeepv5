
import { GoogleGenAI, Chat, GenerateContentResponse } from "@google/genai";
import { SYSTEM_INSTRUCTION, DEFAULT_MODEL } from "../constants";

// --- ROBUST RAW FETCH API (For Testing & Fallback) ---
export const callGeminiAPI = async (prompt: string, apiKey: string, modelId: string = 'gemini-2.5-flash'): Promise<string> => {
  // 1. Clean Model ID
  const cleanModelId = modelId.trim() || 'gemini-2.5-flash';
  
  console.log(`[API START] Calling model: ${cleanModelId}`);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModelId}:generateContent?key=${apiKey}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192 // Mức tối đa cho bài dài
    }
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    // --- QUAN TRỌNG: BẮT LỖI CHI TIẾT ---
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      const errorMessage = errorBody.error?.message || response.statusText;
      const errorCode = response.status;
      
      console.error(`[API ERROR] ${errorCode}: ${errorMessage}`);
      
      // Ném lỗi ra để UI hiển thị nguyên văn
      throw new Error(`Google API Error (${errorCode}): ${errorMessage}`);
    }

    const data = await response.json();

    // Kiểm tra xem có nội dung trả về không
    if (!data.candidates || data.candidates.length === 0) {
      throw new Error("API trả về thành công nhưng không có nội dung (Blocked by Safety filters?)");
    }

    // Trả về text an toàn
    return data.candidates[0].content?.parts?.[0]?.text || "";

  } catch (error: any) {
    // REMOVED FALLBACK: As requested, throw error immediately instead of falling back.
    console.error("API Call Failed:", error);
    throw error;
  }
};

// --- DETAILED DEBUG CONNECTION TEST FUNCTION (USER PROVIDED) ---
export const testConnectionSimple = async (apiKey: string): Promise<void> => {
  // 1. Kiểm tra sơ bộ Key
  if (!apiKey) { 
    alert("⚠️ Chưa nhập API Key!"); 
    return; 
  }
  
  if (apiKey.trim().length < 30) { 
    alert("⚠️ API Key có vẻ quá ngắn. Hãy kiểm tra lại!"); 
    return; 
  }

  const cleanKey = apiKey.trim();
  // Hardcode Gemini 2.5 Flash for stability baseline check
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${cleanKey}`;

  alert(`🚀 Đang gửi tín hiệu đến Google...\nModel: Gemini 2.5 Flash`);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Hello" }] }] })
    });

    // 2. Phân tích lỗi HTTP (Lỗi từ Google)
    if (!response.ok) {
      const errorText = await response.text(); // Lấy nguyên văn lỗi
      let errorObj;
      try { errorObj = JSON.parse(errorText); } catch (e) {}
      
      const status = response.status;
      const message = errorObj?.error?.message || errorText || response.statusText;

      if (status === 400) {
        alert(`❌ LỖI 400 (Bad Request):\nKey sai hoặc Dữ liệu gửi đi bị lỗi.\nChi tiết: ${message}`);
      } else if (status === 403) {
        alert(`❌ LỖI 403 (Quyền truy cập):\nKey đúng nhưng Project chưa có quyền hoặc chưa Link thẻ Visa.\nChi tiết: ${message}`);
      } else if (status === 404) {
        alert(`❌ LỖI 404 (Sai đường dẫn):\nModel không tồn tại (Có thể Gemini 2.5 chưa available ở region của bạn).\nChi tiết: ${message}`);
      } else if (status === 429) {
        alert(`❌ LỖI 429 (Hết tiền/Quota):\nBạn gọi quá nhanh hoặc hết hạn ngạch Free.\nChi tiết: ${message}`);
      } else {
        alert(`❌ LỖI HTTP ${status}:\n${message}`);
      }
      return;
    }

    // 3. Thành công
    const data = await response.json();
    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || "No response text";
    alert(`✅ KẾT NỐI THÀNH CÔNG!\nGemini 2.5 Flash trả lời: "${reply}"`);

  } catch (error: any) {
    // 4. Phân tích lỗi Mạng (Lỗi từ Trình duyệt/AdBlock/CORS)
    console.error(error);
    if (error.message && error.message.includes("Failed to fetch")) {
      alert("❌ LỖI MẠNG (FAILED TO FETCH):\n\nNguyên nhân có thể do:\n1. Trình duyệt chặn CORS (Rất phổ biến).\n2. AdBlock đang chặn 'googleapis.com'.\n3. Mạng công ty/VPN chặn.");
    } else {
      alert(`❌ LỖI KHÔNG XÁC ĐỊNH:\n${error.message}`);
    }
  }
};

// We create a new instance each time to support key rotation
export const createChatSession = (
  customApiKey?: string, 
  customSystemInstruction?: string,
  modelId: string = DEFAULT_MODEL
): Chat => {
  // Use custom key if provided, otherwise fallback to env variable
  const apiKey = customApiKey || process.env.API_KEY;

  if (!apiKey) {
    console.error("Missing API Key");
    throw new Error("API Key not found. Please add keys in Settings or configure env variables.");
  }

  const ai = new GoogleGenAI({ apiKey });
  
  return ai.chats.create({
    model: modelId,
    config: {
      // Allow overriding system instruction, default to the narration persona
      systemInstruction: customSystemInstruction !== undefined ? customSystemInstruction : SYSTEM_INSTRUCTION,
      temperature: 0.7, // Creative but controlled
    },
  });
};

export const sendMessageStream = async (
  chat: Chat, 
  message: string, 
  onChunk: (text: string) => void
): Promise<string> => {
  let fullResponse = "";
  try {
    const responseStream = await chat.sendMessageStream({ message });
    
    for await (const chunk of responseStream) {
      const c = chunk as GenerateContentResponse;
      if (c.text) {
        fullResponse += c.text;
        onChunk(c.text);
      }
    }
  } catch (error: any) {
    console.error("SDK Stream Error:", error);
    // Transform generic SDK errors into something readable if possible
    let errorMsg = error.message || "Unknown error";
    if (errorMsg.includes("404")) errorMsg = `Google API Error (404): Model '${chat.model}' not found.`;
    
    // Pass specific status codes for retry logic
    if (errorMsg.includes("429") || errorMsg.includes("403") || errorMsg.includes("503") || errorMsg.includes("quota") || errorMsg.includes("limit")) {
        // Append a specific tag for the App to catch
        throw new Error(`[RETRYABLE] ${errorMsg}`);
    }
    
    throw new Error(errorMsg);
  }
  return fullResponse;
};

export const isRetryableError = (error: any): boolean => {
    const msg = (error.message || "").toLowerCase();
    return msg.includes("[retryable]") || 
           msg.includes("429") || 
           msg.includes("403") || 
           msg.includes("503") || 
           msg.includes("quota") || 
           msg.includes("too many requests") ||
           msg.includes("overloaded");
};
