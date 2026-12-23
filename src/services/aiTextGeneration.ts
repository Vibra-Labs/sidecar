import { getAuth } from 'firebase/auth';
import { getApiBaseUrl } from './api';

interface ApiErrorBody {
  message?: string;
  error?: string;
  code?: string;
}

/** Error thrown for a failed AI request, with the HTTP status and API error code. */
export interface AIRequestError extends Error {
  code?: string;
  status?: number;
}

/** Options for improving text or generating from an image; extra keys are sent to the API as-is. */
export interface TextGenerationOptions {
  improvements?: string[];
  maxLength?: number;
  tone?: string;
  includeEmojis?: boolean;
  includeHashtags?: boolean;
  [option: string]: unknown;
}

export interface SinglePostOptions {
  prompt?: string;
  maxLength?: number;
  tone?: string;
  includeEmojis?: boolean;
  includeHashtags?: boolean;
  platform?: string;
}

/** A suggestion returned by the AI; the server decides its fields. */
export type TextSuggestion = Record<string, unknown> | string;

interface SuggestionsResponse {
  suggestions?: TextSuggestion[];
}

interface SinglePostResponse {
  post?: unknown;
  metadata?: unknown;
}

// Helper function to get auth token
async function getAuthToken(): Promise<string> {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User not authenticated');
  }
  // Always use real token - Firebase Auth works with emulators
  return await user.getIdToken();
}

// Helper function to make authenticated requests
async function makeAuthenticatedRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = await getAuthToken();

  const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorData: ApiErrorBody = await response.json().catch(() => ({ message: 'Network error' }));
    const error: AIRequestError = Object.assign(
      new Error(errorData.message || errorData.error || `HTTP ${response.status}: ${response.statusText}`),
      { code: errorData.code, status: response.status }
    );
    throw error;
  }

  return response.json();
}

// AI Text Generation Service
class AITextGenerationService {
  // Improve existing text
  async improveText(originalText: string, options: TextGenerationOptions = {}): Promise<TextSuggestion[]> {
    try {
      const result = await makeAuthenticatedRequest<SuggestionsResponse>('/ai/improve-text', {
        method: 'POST',
        body: JSON.stringify({
          originalText,
          type: 'improvement',
          improvements: options.improvements || ['engagement', 'clarity', 'tone'],
          maxLength: options.maxLength || 500,
          tone: options.tone || 'professional',
          includeEmojis: options.includeEmojis !== false,
          includeHashtags: options.includeHashtags !== false,
          platform: 'threads',
          ...options
        }),
      });

      if (!result?.suggestions?.length) {
        throw new Error('AI did not return any suggestions. Please try again.');
      }
      return result.suggestions;
    } catch (error) {
      console.error('Error improving text:', error);
      throw error;
    }
  }

  // Generate text based on image analysis
  async generateFromImage(imageFile: File, options: TextGenerationOptions = {}): Promise<TextSuggestion[]> {
    try {
      // Convert image to base64 for API
      const base64Image = await this.fileToBase64(imageFile);

      const result = await makeAuthenticatedRequest<SuggestionsResponse>('/ai/analyze-image', {
        method: 'POST',
        body: JSON.stringify({
          image: base64Image,
          mimeType: imageFile?.type || 'image/jpeg',
          type: 'image_analysis',
          generateText: true,
          maxLength: options.maxLength || 500,
          tone: options.tone || 'professional',
          includeEmojis: options.includeEmojis !== false,
          includeHashtags: options.includeHashtags !== false,
          platform: 'threads',
          ...options
        }),
      });

      if (!result?.suggestions?.length) {
        throw new Error('Image analysis did not return any suggestions. Please try another image or try again.');
      }

      return result.suggestions;
    } catch (error) {
      console.error('Error analyzing image:', error);
      const message = error instanceof Error ? error.message : '';
      throw new Error(message || 'Image analysis failed. Please try again.');
    }
  }

  // Helper: Convert file to base64
  async fileToBase64(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        // Remove the data URL prefix to get just the base64 data
        const base64 = String(reader.result).split(',')[1];
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // Generate a single post from brand profile or custom prompt (charges 1 post credit)
  async generateSinglePost(
    accountId: string | null = null,
    options: SinglePostOptions = {}
  ): Promise<{ post: unknown; metadata: unknown }> {
    try {
      const result = await makeAuthenticatedRequest<SinglePostResponse>('/ai/generate-single-post', {
        method: 'POST',
        body: JSON.stringify({
          accountId,
          prompt: options.prompt, // Custom user prompt for varied generation
          maxLength: options.maxLength || 500,
          tone: options.tone,
          includeEmojis: options.includeEmojis !== false,
          includeHashtags: options.includeHashtags !== false,
          platform: options.platform || 'threads',
        }),
      });

      return {
        post: result.post,
        metadata: result.metadata,
      };
    } catch (error) {
      console.error('Error generating single post:', error);
      throw error;
    }
  }
}

// Create singleton instance
const aiTextGenerationService = new AITextGenerationService();

export default aiTextGenerationService;
