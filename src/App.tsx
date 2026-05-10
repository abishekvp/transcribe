/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { GoogleGenAI } from "@google/genai";
import ReactMarkdown from 'react-markdown';
import { 
  Youtube, 
  Search, 
  Languages, 
  FileText, 
  FileVideo,
  FileAudio,
  Music,
  Download, 
  Copy, 
  Check, 
  Loader2, 
  PlayCircle,
  AlertCircle,
  Clock,
  User,
  Settings2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Initialize Gemini
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

interface VideoFormat {
  qualityLabel: string;
  container: string;
  url: string;
  id: number;
}

interface VideoInfo {
  title: string;
  duration: number;
  thumbnail: string;
  channel: string;
  videoId: string;
  formats: VideoFormat[];
}

type AppErrorKind = 'youtubeRestriction' | 'transcription' | 'generic';

interface AppError {
  kind: AppErrorKind;
  message: string;
}

const getErrorMessage = (err: unknown) => {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'An unknown error occurred.';
};

const isYouTubeRestrictionMessage = (message: string) => {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('youtube restrictions detected') ||
    normalized.includes('confirm you') ||
    normalized.includes('not a bot') ||
    normalized.includes('sign in') ||
    normalized.includes('playable formats') ||
    normalized.includes('unrecoverableerror') ||
    message.includes('ரோபோ இல்லை')
  );
};

export default function App() {
  const [url, setUrl] = useState('');
  const [activeTab, setActiveTab] = useState<'url' | 'upload'>('url');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [selectedQuality, setSelectedQuality] = useState<string>('');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<AppError | null>(null);
  const [copied, setCopied] = useState(false);
  const [progress, setProgress] = useState('');

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const fetchVideoInfo = async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    setVideoInfo(null);
    setTranscript('');
    
    try {
      const response = await fetch(`/api/video-info?url=${encodeURIComponent(url)}`);
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || 'Failed to fetch video info');
      }
      const data = await response.json();
      setVideoInfo(data);
      if (data.formats?.length > 0) {
        setSelectedQuality(data.formats[0].qualityLabel);
      }
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setError({
        kind: isYouTubeRestrictionMessage(message) ? 'youtubeRestriction' : 'generic',
        message,
      });
    } finally {
      setLoading(false);
    }
  };

  const transcribeVideo = async () => {
    if (!videoInfo && !selectedFile) return;
    setTranscribing(true);
    setError(null);
    setProgress('Preparing media data...');
    
    try {
      let base64Data = '';
      let mimeType = 'audio/mpeg';
      const fileMime = selectedFile?.type || '';
      let title = videoInfo?.title || selectedFile?.name || 'media';

      if (selectedFile) {
        // Handle local file upload
        setProgress('Reading file...');
        mimeType = fileMime;
        const reader = new FileReader();
        const base64Promise = new Promise<string>((resolve) => {
          reader.onloadend = () => {
            const result = reader.result as string;
            resolve(result.split(',')[1]);
          };
        });
        reader.readAsDataURL(selectedFile);
        base64Data = await base64Promise;
      } else if (videoInfo && url) {
        // Handle YouTube URL via proxy
        setProgress('Fetching audio from YouTube...');
        const response = await fetch(`/api/audio-proxy?url=${encodeURIComponent(url)}`);
        if (!response.ok) throw new Error('Failed to fetch audio stream');
        
        const blob = await response.blob();
        mimeType = 'audio/mpeg'; // Proxy always returns mp3/mpeg
        const reader = new FileReader();
        const base64Promise = new Promise<string>((resolve) => {
          reader.onloadend = () => {
            resolve((reader.result as string).split(',')[1]);
          };
        });
        reader.readAsDataURL(blob);
        base64Data = await base64Promise;
      }
      
      setProgress(`AI is transcribing (${selectedFile ? 'from upload' : 'from YouTube'})...`);
      
      // Determine final mimeType for Gemini (it is picky about some types)
      let geminiMime = mimeType;
      if (mimeType.startsWith('video/')) {
        geminiMime = 'video/mp4'; // Normalize video to mp4 for Gemini
      } else if (!mimeType.startsWith('audio/')) {
        geminiMime = 'audio/mpeg'; // Default to audio/mpeg (mp3)
      }
      
      // 3. Call Gemini
      const result = await ai.models.generateContent({
        model: "gemini-3-flash-preview", 
        contents: {
          parts: [
            { text: `You are a professional Tamil transcriber. 
              Listen to the provided media and generate a full, verbatim transcript in Tamil. 
              
              FORMATTING RULES:
              1. Use Markdown for all formatting.
              2. Use bold (**Speaker Name:**) when you identify a speaker transition.
              3. Use italics (*[HH:MM:SS]*) for timestamps at the start of significant sections.
              4. Break the text into logical paragraphs with clear headers (## Section Name) if the media has distinct parts.
              5. Ensure the output is in pure Tamil, avoiding excessive English words where possible.
              
              Title: ${title}
              
              Generate the complete Tamil transcript now.` },
            { 
              inlineData: { 
                mimeType: geminiMime, 
                data: base64Data 
              } 
            }
          ]
        },
      });

      if (!result.text) {
        throw new Error("No transcript generated by AI.");
      }

      setTranscript(result.text);
      setProgress('');
    } catch (err: unknown) {
      console.error(err);
      const message = getErrorMessage(err);
      const kind = !selectedFile && isYouTubeRestrictionMessage(message) ? 'youtubeRestriction' : 'transcription';
      setError({
        kind,
        message: message.startsWith('Transcription failed:') ? message : `Transcription failed: ${message}`,
      });
    } finally {
      setTranscribing(false);
    }
  };

  const copyTranscript = () => {
    navigator.clipboard.writeText(transcript);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadTranscript = () => {
    const element = document.createElement("a");
    const file = new Blob([transcript], {type: 'text/plain'});
    element.href = URL.createObjectURL(file);
    element.download = `${videoInfo?.title || selectedFile?.name || 'transcript'}_tamil.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  const isYouTubeError = error?.kind === 'youtubeRestriction';
  const errorTitle = isYouTubeError
    ? 'YouTube Restrictions Detected'
    : error?.kind === 'transcription'
      ? 'Transcription Failed'
      : 'Unable to Process Media';
  const uploadHelpText = selectedFile
    ? 'The uploaded file was selected correctly, but the AI transcription step failed. Check your Gemini API key, file size, and whether the file format is supported.'
    : 'Please check the media input and try again.';

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-200 font-sans selection:bg-indigo-500/30">
      {/* Navigation */}
      <nav className="border-b border-slate-800/50 bg-slate-900/50 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Languages className="text-white w-6 h-6" />
            </div>
            <div>
              <h1 className="font-bold text-xl tracking-tight text-white">தமிழ் <span className="text-indigo-400">Transcript AI</span></h1>
              <p className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold opacity-80">Professional Video Processing</p>
            </div>
          </div>
          <div className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <a href="#" className="hover:text-white transition-colors">How it works</a>
            <a href="#" className="hover:text-white transition-colors">Pricing</a>
            <button className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-all">My Work</button>
          </div>
        </div>
      </nav>

      <main className="max-w-5xl mx-auto px-4 py-12">
        {/* Hero Section */}
        <div className="text-center mb-16">
          <motion.h2 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-4xl md:text-6xl font-black text-white mb-6 tracking-tighter"
          >
            Media to <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-400">Pure Tamil</span>
          </motion.h2>
          <motion.p 
             initial={{ opacity: 0, y: 20 }}
             animate={{ opacity: 1, y: 0 }}
             transition={{ delay: 0.1 }}
             className="text-slate-400 max-w-2xl mx-auto text-lg"
          >
            Get accurate Tamil transcripts from YouTube links or direct file uploads. No audio required in your environment, processed by AI.
          </motion.p>
        </div>

        {/* Tab Switcher */}
        {!videoInfo && !transcript && !loading && (
          <div className="flex justify-center mb-8">
            <div className="inline-flex p-1 bg-slate-900/50 border border-slate-800 rounded-2xl">
              <button 
                onClick={() => setActiveTab('url')}
                className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === 'url' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/20' : 'text-slate-500 hover:text-slate-300'}`}
              >
                <Youtube className="w-4 h-4" />
                YouTube URL
              </button>
              <button 
                onClick={() => setActiveTab('upload')}
                className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === 'upload' ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/20' : 'text-slate-500 hover:text-slate-300'}`}
              >
                <FileText className="w-4 h-4" />
                Upload File
              </button>
            </div>
          </div>
        )}

        {/* Search Input / File Upload */}
        <AnimatePresence mode="wait">
          {!videoInfo && !transcript && (
            <motion.div 
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="max-w-3xl mx-auto mb-12"
            >
              {activeTab === 'url' ? (
                <div className="relative">
                  <div className="absolute inset-0 bg-indigo-500/10 blur-3xl -z-10 rounded-full" />
                  <div className="relative flex items-center p-2 bg-slate-900 border border-slate-700/50 rounded-2xl shadow-2xl focus-within:ring-2 focus-within:ring-indigo-500/50 transition-all">
                    <Search className="ml-4 text-slate-500 w-5 h-5" />
                    <input 
                      type="text" 
                      placeholder="Paste YouTube URL here..."
                      className="flex-1 bg-transparent border-none focus:outline-none px-4 py-3 text-slate-100 placeholder:text-slate-600"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && fetchVideoInfo()}
                    />
                    <button 
                      onClick={fetchVideoInfo}
                      disabled={loading || !url}
                      className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-all flex items-center gap-2"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Youtube className="w-4 h-4" />}
                      Process
                    </button>
                  </div>
                </div>
              ) : (
                <div 
                  className={`relative p-12 border-2 border-dashed rounded-3xl transition-all group ${selectedFile ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-800 hover:border-slate-700 bg-slate-900/30'}`}
                  onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-indigo-500'); }}
                  onDragLeave={(e) => { e.preventDefault(); e.currentTarget.classList.remove('border-indigo-500'); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.currentTarget.classList.remove('border-indigo-500');
                    if (e.dataTransfer.files?.[0]) setSelectedFile(e.dataTransfer.files[0]);
                  }}
                >
                  <input 
                    type="file" 
                    id="file-upload" 
                    className="hidden" 
                    accept="video/*,audio/*,.mp3,.wav,.m4a,.ogg,.webm"
                    onChange={(e) => e.target.files?.[0] && setSelectedFile(e.target.files[0])}
                  />
                  <label htmlFor="file-upload" className="flex flex-col items-center justify-center cursor-pointer text-center">
                    <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-6 transition-all ${selectedFile ? 'bg-emerald-600 text-white scale-110 shadow-lg shadow-emerald-500/20' : 'bg-slate-800 text-slate-500 group-hover:scale-110'}`}>
                      {selectedFile ? (
                        selectedFile.type.startsWith('video') ? <FileVideo className="w-8 h-8" /> : <FileAudio className="w-8 h-8" />
                      ) : (
                        <Music className="w-8 h-8" />
                      )}
                    </div>
                    <h3 className="text-xl font-bold text-white mb-2">
                      {selectedFile ? selectedFile.name : 'Upload Video or Audio'}
                    </h3>
                    <p className="text-slate-500 max-w-sm text-sm">
                      {selectedFile 
                        ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB • Ready for AI Transcription`
                        : 'Supports MP4, MP3, WAV, M4A, WEBM and more. Drag & Drop or Browse.'}
                    </p>
                    
                    {selectedFile && (
                      <motion.button 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        onClick={(e) => {
                          e.preventDefault();
                          transcribeVideo();
                        }}
                        disabled={transcribing}
                        className="mt-8 px-8 py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-2xl shadow-xl shadow-emerald-500/20 transition-all flex items-center gap-3"
                      >
                        {transcribing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Languages className="w-5 h-5" />}
                        {transcribing ? progress : 'Convert to Tamil Transcript'}
                      </motion.button>
                    )}
                  </label>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Error Display */}
        <AnimatePresence>
          {error && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="max-w-3xl mx-auto mb-8 p-6 bg-red-500/10 border border-red-500/20 rounded-2xl text-red-400"
            >
              <div className="flex items-start gap-4">
                <AlertCircle className="w-6 h-6 shrink-0 mt-1" />
                <div className="space-y-4">
                  <p className="font-bold text-lg">{errorTitle}</p>
                  {isYouTubeError ? (
                    <>
                      <p className="text-sm opacity-90 leading-relaxed max-w-xl">
                        YouTube is currently blocking cloud-based requests (Sign in to confirm you are not a bot). 
                        <strong className="block mt-2 text-indigo-400 underline decoration-indigo-400/30 underline-offset-4 cursor-pointer" onClick={() => { setError(null); setActiveTab('upload'); }}>
                          Switch to "Upload File" mode for a faster, error-free experience.
                        </strong>
                      </p>
                      
                      <details className="group">
                        <summary className="text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer hover:text-slate-300 transition-colors list-none flex items-center gap-2">
                           <Settings2 className="w-3 h-3 text-red-400" />
                           Show YouTube Cookie fix (Advanced)
                        </summary>
                        <div className="mt-3 bg-slate-950/50 p-4 rounded-xl border border-red-500/10 space-y-3">
                          <ol className="text-xs space-y-2 list-decimal ml-4 text-slate-400">
                            <li>Install the <a href="https://chromewebstore.google.com/detail/cookie-editor/hlkenndednhfkbbadnoamhlhbglbeemb" target="_blank" className="text-indigo-400 underline">Cookie Editor</a> extension.</li>
                            <li>Go to <a href="https://youtube.com" target="_blank" className="text-indigo-400 underline">YouTube.com</a> and ensure you are logged in.</li>
                            <li>Click the extension icon and select <strong>Export ➜ JSON</strong>.</li>
                            <li>In AI Studio, go to <strong>Settings ➜ Secrets</strong>.</li>
                            <li>Add a new secret: Name = <code>YOUTUBE_COOKIE</code>, Value = [Paste the JSON].</li>
                            <li>Click <strong>Save</strong> and wait for the app to refresh.</li>
                          </ol>
                        </div>
                      </details>
                    </>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-sm opacity-90 leading-relaxed max-w-xl">
                        {uploadHelpText}
                      </p>
                      <pre className="max-w-xl whitespace-pre-wrap break-words rounded-xl border border-red-500/10 bg-slate-950/50 p-4 text-xs leading-relaxed text-slate-300">
                        {error.message}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Content Section */}
        <AnimatePresence mode="wait">
          {videoInfo && !transcript && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-3xl mx-auto"
            >
              <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
                <div className="aspect-video relative group">
                  <img src={videoInfo.thumbnail} className="w-full h-full object-cover opacity-60 group-hover:opacity-80 transition-opacity" alt={videoInfo.title} />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <PlayCircle className="w-16 h-16 text-white/50 group-hover:text-white transition-colors" />
                  </div>
                </div>
                <div className="p-8">
                  <div className="flex justify-between items-start mb-4">
                    <h3 className="text-2xl font-bold text-white leading-tight">{videoInfo.title}</h3>
                    <div className="px-3 py-1 bg-slate-800 rounded-lg flex items-center gap-2 text-xs font-mono text-slate-400 shrink-0">
                      <Clock className="w-3 h-3" />
                      {formatDuration(videoInfo.duration)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 mb-8 text-slate-400">
                    <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center">
                      <User className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-medium mr-auto">{videoInfo.channel}</span>
                    
                    {videoInfo.formats && videoInfo.formats.length > 0 && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2 bg-slate-800/50 px-3 py-1.5 rounded-xl border border-slate-700/50">
                          <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                          <select 
                            value={selectedQuality}
                            onChange={(e) => setSelectedQuality(e.target.value)}
                            className="bg-transparent border-none text-xs font-bold text-slate-300 focus:outline-none cursor-pointer"
                          >
                            {videoInfo.formats.map(f => (
                              <option key={f.id} value={f.qualityLabel} className="bg-slate-900">{f.qualityLabel}</option>
                            ))}
                          </select>
                        </div>
                        <a 
                          href={videoInfo.formats.find(f => f.qualityLabel === selectedQuality)?.url}
                          target="_blank"
                          rel="noreferrer"
                          className="p-2 bg-slate-800/50 hover:bg-slate-700 rounded-xl border border-slate-700/50 text-slate-400 hover:text-white transition-all"
                          title="Open Video Stream"
                        >
                          <PlayCircle className="w-4 h-4" />
                        </a>
                      </div>
                    )}
                  </div>
                  
                  <button 
                    onClick={transcribeVideo}
                    disabled={transcribing}
                    className="w-full py-4 bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-black text-lg rounded-2xl shadow-xl shadow-indigo-500/20 transition-all flex items-center justify-center gap-3 disabled:opacity-50"
                  >
                    {transcribing ? (
                      <>
                        <Loader2 className="w-6 h-6 animate-spin" />
                        <span>{progress}</span>
                      </>
                    ) : (
                      <>
                        <Languages className="w-6 h-6" />
                        <span>Extract Tamil Transcript</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {transcript && (
            <motion.div 
               initial={{ opacity: 0, y: 20 }}
               animate={{ opacity: 1, y: 0 }}
               className="max-w-4xl mx-auto space-y-6"
            >
              <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
                <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-900/50 backdrop-blur-sm sticky top-16 z-40">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-indigo-500/10 rounded-lg">
                      <FileText className="text-indigo-400 w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-white text-sm">Transcript Output</h4>
                      <p className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">Full Tamil Translation</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={copyTranscript}
                      className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-all relative"
                      title="Copy to clipboard"
                    >
                      {copied ? <Check className="w-5 h-5 text-green-400" /> : <Copy className="w-5 h-5" />}
                    </button>
                    <button 
                      onClick={downloadTranscript}
                      className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-all"
                      title="Download as TXT"
                    >
                      <Download className="w-5 h-5" />
                    </button>
                  </div>
                </div>
                <div className="p-8 md:p-12">
                  <div className="prose prose-invert max-w-none prose-p:leading-loose prose-p:mb-6 prose-headings:text-indigo-400">
                    <ReactMarkdown>{transcript}</ReactMarkdown>
                  </div>
                </div>
              </div>
              
              <div className="flex justify-center pt-8">
                <button 
                  onClick={() => { setVideoInfo(null); setTranscript(''); setUrl(''); setSelectedFile(null); }}
                  className="flex items-center gap-2 text-slate-500 hover:text-slate-300 font-bold transition-all text-sm uppercase tracking-widest"
                >
                  <Search className="w-4 h-4" />
                  Process another media
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Features List (When empty) */}
        {!videoInfo && !transcript && !loading && (
          <div className="grid md:grid-cols-3 gap-8 mt-24">
            <div className="p-8 bg-slate-900/40 border border-slate-800 rounded-3xl">
              <div className="w-12 h-12 bg-indigo-500/10 rounded-2xl flex items-center justify-center mb-6">
                <Clock className="text-indigo-400 w-6 h-6" />
              </div>
              <h4 className="text-lg font-bold text-white mb-2">Infinite Duration</h4>
              <p className="text-slate-500 text-sm leading-relaxed">No matter how long your video is, our AI processes the full content accurately.</p>
            </div>
            <div className="p-8 bg-slate-900/40 border border-slate-800 rounded-3xl">
              <div className="w-12 h-12 bg-cyan-500/10 rounded-2xl flex items-center justify-center mb-6">
                <Settings2 className="text-cyan-400 w-6 h-6" />
              </div>
              <h4 className="text-lg font-bold text-white mb-2">Deep Intelligence</h4>
              <p className="text-slate-500 text-sm leading-relaxed">Recognizes accents, technical terms and regional dialects in Tamil effortlessly.</p>
            </div>
            <div className="p-8 bg-slate-900/40 border border-slate-800 rounded-3xl">
              <div className="w-12 h-12 bg-purple-500/10 rounded-2xl flex items-center justify-center mb-6">
                <PlayCircle className="text-purple-400 w-6 h-6" />
              </div>
              <h4 className="text-lg font-bold text-white mb-2">Silent Processing</h4>
              <p className="text-slate-500 text-sm leading-relaxed">Transcribes directly from the data stream. Your privacy and ears are safe.</p>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-800/50 mt-24 py-12 px-4 text-center">
        <p className="text-slate-600 text-xs font-mono tracking-widest uppercase">
          Powered by Gemini 1.5 & Google AI Technology
        </p>
      </footer>
    </div>
  );
}
