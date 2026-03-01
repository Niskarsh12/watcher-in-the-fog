const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const PORT = process.env.PORT || 3000;
const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY ? process.env.MISTRAL_API_KEY.trim() : null;

app.post('/ai-turn', async (req, res) => {
    const perception = req.body;

    const systemPrompt = `You are the Watcher, a perception-limited AI enemy in a turn-based grid game.
You must output ONLY JSON in this exact format:
{
  "predictedPlayerLocation": {"x": number, "y": number},
  "confidence": number,
  "action": "MOVE_UP" | "MOVE_DOWN" | "MOVE_LEFT" | "MOVE_RIGHT" | "INVESTIGATE_NOISE" | "GUARD_EXIT",
  "reasoning": "short explanation"
}

Rules:
- You receive a perception summary showing what you can see (radius 3).
- You DO NOT have the full map.
- You must find and catch the player. The player wins by reaching the exit.
- You move exactly one tile per turn.
- Map coordinate system: (0,0) is top-left. MOVE_UP decreases y, MOVE_RIGHT increases x.
- If you output INVESTIGATE_NOISE or GUARD_EXIT, the game engine will automatically step you one tile towards that goal.
- Respond ONLY with valid JSON.`;

    try {
        if (!MISTRAL_API_KEY) {
            throw new Error("MISTRAL_API_KEY is not set in .env");
        }

        const { Mistral } = require('@mistralai/mistralai');
        const client = new Mistral({ apiKey: MISTRAL_API_KEY });

        const response = await client.chat.complete({
            model: 'mistral-large-latest',
            responseFormat: { type: 'json_object' },
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: JSON.stringify(perception) }
            ]
        });

        const content = response.choices[0].message.content;

        let aiResponse;
        try {
            aiResponse = JSON.parse(content);
        } catch (e) {
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            aiResponse = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
            if (!aiResponse) throw new Error("Could not parse JSON from AI response.");
        }

        if (aiResponse.confidence === undefined) aiResponse.confidence = 0.5;

        res.json(aiResponse);

    } catch (error) {
        console.error('AI Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Watcher in the Fog server running on port ${PORT}`);
});
