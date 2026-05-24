import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Parse JSON
  app.use(express.json());

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  // Product description generation powered by Gemini API
  app.post("/api/generate-description", async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ 
        error: "GEMINI_API_KEY is not defined. Please add GEMINI_API_KEY inside the Secrets panel in AI Studio UI." 
      });
    }

    const { name, category, features } = req.body;
    if (!name || !category) {
      return res.status(400).json({ error: "Product name and category are required." });
    }

    try {
      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const prompt = `Write an optimized, highly compelling, and stylish e-commerce product description for:
Name: ${name}
Category: ${category}
Key Features/Notes: ${features || "Modern styling, high performance, robust construct."}

Output only the description paragraphs (no markdown headers or pricing placeholders), exactly 2 to 3 sentences, written in clean, engaging copy.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
      });

      res.json({ description: response.text?.trim() });
    } catch (err: any) {
      console.error("Gemini API Error in backend:", err);
      res.status(500).json({ error: err.message || "Failed to generate AI product description." });
    }
  });

  // AI Catalog Quality & Price Audit Endpoint
  app.post("/api/audit-catalog", async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ 
        error: "GEMINI_API_KEY is not defined. Please add GEMINI_API_KEY inside the Secrets panel in AI Studio UI." 
      });
    }

    const { products } = req.body;
    if (!products || !Array.isArray(products) || products.length === 0) {
      return res.status(400).json({ error: "At least one product is required for auditing." });
    }

    try {
      const { GoogleGenAI, Type } = await import("@google/genai");
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const productsSummary = products.map((p: any) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        price: p.price,
        stock: p.stock,
        descLength: p.description?.length || 0,
        description: p.description
      }));

      const prompt = `You are an expert e-commerce store consultant and product listing optimizer. Analyze the following list of active products and identify pricing levels (such as extremely low price deals, high/premium items), stock levels safety (shortage risks), and copy quality (categorized into highly-optimized Good vs. Low Quality / incomplete product listings).

Products to analyze:
${JSON.stringify(productsSummary, null, 2)}

Provide a strict, standardized JSON response analyzing this inventory. Categorize items into:
1. Low Price Bargain items (Highly affordable, excellent entry points for buyer capture, under 15k INR)
2. High Price Premium items (Expensive flagship items, requires luxury description)
3. Good Quality Listings (Rich description, reasonable price and healthy stock)
4. Low Quality Listings (Short descriptions, low or zero stock, needs improvement)
5. Actionable strategic recommendation tips for the shop administrator.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            required: ["overallSummary", "lowPriceSkus", "highPriceSkus", "goodQualitySkus", "lowQualitySkus", "strategicAdvice"],
            properties: {
              overallSummary: {
                type: Type.STRING,
                description: "A 2-3 sentence overview of the inventory health, quality, and pricing structure."
              },
              lowPriceSkus: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ["id", "name", "price", "reason"],
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    price: { type: Type.NUMBER },
                    reason: { type: Type.STRING, description: "Why this is classified as a low price item and how to leverage it." }
                  }
                }
              },
              highPriceSkus: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ["id", "name", "price", "reason"],
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    price: { type: Type.NUMBER },
                    reason: { type: Type.STRING, description: "Why this is classified as high/premium." }
                  }
                }
              },
              goodQualitySkus: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ["id", "name", "reason"],
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    reason: { type: Type.STRING, description: "What makes this listing optimized/good quality." }
                  }
                }
              },
              lowQualitySkus: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ["id", "name", "reason", "suggestion"],
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    reason: { type: Type.STRING, description: "Why this listing is low quality (e.g. description is too short, zero stock)." },
                    suggestion: { type: Type.STRING, description: "Clear actionable fix." }
                  }
                }
              },
              strategicAdvice: {
                type: Type.ARRAY,
                description: "List of 3 concrete recommendations.",
                items: { type: Type.STRING }
              }
            }
          }
        }
      });

      res.json(JSON.parse(response.text || "{}"));
    } catch (err: any) {
      console.error("Gemini Store Audit API Error:", err);
      res.status(500).json({ error: err.message || "Failed to perform AI Catalog Audit." });
    }
  });

  // Serve static files / Vite SPA router
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server starting on http://localhost:${PORT}`);
  });
}

startServer();
