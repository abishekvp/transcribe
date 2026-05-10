import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import ytdl from "@distube/ytdl-core";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // Helper to create YTDL Agent with cookies
  const getAgent = () => {
    if (!process.env.YOUTUBE_COOKIE) return undefined;
    try {
      const cookieJson = JSON.parse(process.env.YOUTUBE_COOKIE);
      return ytdl.createAgent(Array.isArray(cookieJson) ? cookieJson : [cookieJson]);
    } catch (e) {
      const cookies = process.env.YOUTUBE_COOKIE.split(';').map(c => {
        const [name, ...value] = c.split('=');
        if (!name) return null;
        return { 
          name: name.trim(), 
          value: value.join('=').trim(), 
          domain: ".youtube.com" 
        };
      }).filter(Boolean) as any[];
      return ytdl.createAgent(cookies);
    }
  };

  // API Route to fetch video info
  app.get("/api/video-info", async (req, res) => {
    const videoUrl = req.query.url as string;
    if (!videoUrl) {
      return res.status(400).json({ error: "URL is required" });
    }

    try {
      const agent = getAgent();
      const options = {
        agent,
        requestOptions: {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            "Accept-Language": "ta-IN,ta;q=0.9,en-US;q=0.8,en;q=0.7",
          }
        }
      };

      const info = await ytdl.getInfo(videoUrl, options);
      const { title, lengthSeconds, thumbnails, author, videoId } = info.videoDetails;
      
      const formats = info.formats
        .filter(f => f.hasVideo && f.hasAudio)
        .map(f => ({
          qualityLabel: f.qualityLabel,
          container: f.container,
          url: f.url,
          id: f.itag
        }));

      res.json({
        title,
        duration: parseInt(lengthSeconds),
        thumbnail: thumbnails[thumbnails.length - 1].url,
        channel: author.name,
        videoId,
        formats: formats.filter((v, i, a) => a.findIndex(t => t.qualityLabel === v.qualityLabel) === i)
      });
    } catch (error: any) {
      console.error("Error fetching video info:", error);
      const errorStr = String(error);
      let message = error.message || errorStr;

      // Check for various bot/restriction indicators (English and Tamil)
      const isBotCheck = 
        errorStr.includes("confirm you’re not a bot") || 
        errorStr.includes("ரோபோ இல்லை") || 
        errorStr.includes("Sign in") || 
        errorStr.includes("playable formats") ||
        errorStr.includes("UnrecoverableError");

      if (isBotCheck) {
        message = `YouTube Restrictions Detected. To fix this:
1. Install 'Cookie Editor' extension.
2. Log in to YouTube.com & export cookies as JSON.
3. Add a Secret 'YOUTUBE_COOKIE' in AI Studio Settings.
4. Refresh/Restart the app.`;
      }
      res.status(500).json({ error: message });
    }
  });

  // API Route to proxy audio stream
  app.get("/api/audio-proxy", async (req, res) => {
    const videoUrl = req.query.url as string;
    if (!videoUrl) {
      return res.status(400).send("URL is required");
    }

    try {
      const agent = getAgent();
      const options = {
        filter: "audioonly" as const,
        quality: "highestaudio" as const,
        agent,
        requestOptions: {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          }
        }
      };

      res.setHeader("Content-Type", "audio/mpeg");
      const stream = ytdl(videoUrl, options);

      stream.on("error", (err) => {
        console.error("YTDL Stream Error:", err);
        if (!res.headersSent) {
          res.status(500).send("Error streaming audio: " + err.message);
        }
      });

      stream.pipe(res);
    } catch (error: any) {
      console.error("Error creating audio stream:", error);
      if (!res.headersSent) {
        res.status(500).send("Failed to stream audio");
      }
    }
  });


  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
