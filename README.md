# Watcher in the Fog

![Game Screenshot](screenshot.png) <!-- Update this with an actual screenshot later -->

**Watcher in the Fog** is a turn-based stealth game where the player must escape a grid-based maze while avoiding a relentless, perception-limited AI enemy. This project was built for the **Mistral AI Hackathon**.

## Hackathon Concept: Constrained LLM Reasoning

The core focus of this hackathon submission is exploring how Large Language Models perform spatial reasoning when constrained by strict input and output formats within a sandbox environment.

Instead of a traditional state-machine AI, the "Watcher" is powered entirely by the `mistral-large-latest` API.

### The Architecture: Perception -> Reasoning -> Action

Every turn, a Node API (`server.js`) builds a **Perception Payload**. The Watcher does *not* know the full map. It only knows:
1. What is visible within its line-of-sight (radius of 3 tiles).
2. Any noises it has recently heard.
3. Its own coordinates.

This payload is sent to Mistral along with a strict system prompt enforcing a **JSON-only** response. Mistral must calculate its next move based *only* on the provided perception, outputting a specific action (`MOVE_UP`, `INVESTIGATE_NOISE`, etc.), its predicted location of the player, a confidence score, and a text string detailing its reasoning.

### Example LLM Output:
```json
{
  "predictedPlayerLocation": {"x": 4, "y": 7},
  "confidence": 0.8,
  "action": "INVESTIGATE_NOISE",
  "reasoning": "Heard a noise to the southwest. Moving to investigate the last known location."
}
```

This enforces a paradigm where the LLM is not just generating text, but acting as a distinct, logical entity within a simulation.

## How to Play

**Objective:** Reach the glowing cyan exit door without being caught by the Watcher (red sphere).

**Controls:**
*   **Move:** W, A, S, D or Arrow Keys (1 tile per turn).
*   **Sprint:** Shift + Move. Moves you 2 tiles in a single turn, but generates a noise that the Watcher can hear.
*   **Throw Stone:** Click anywhere within your line of sight to throw a stone and create a distraction noise.

*The green/yellow boxes indicate noises you have made. The faint red box is the Watcher's predicted location for you.*

## Setup Instructions

1.  Clone this repository.
2.  Install dependencies:
    ```bash
    npm install express cors dotenv @mistralai/mistralai
    ```
3.  Create a `.env` file in the root directory and add your Mistral API key:
    ```
    MISTRAL_API_KEY=your_api_key_here
    ```
4.  Start the Node backend server:
    ```bash
    node server.js
    ```
5.  Open `index.html` in your web browser (you can double click it, or use a tool like Live Server).

## Tech Stack
*   **Frontend:** HTML5 Canvas, Vanilla JavaScript, CSS3 Glassmorphism UI.
*   **Backend:** Node.js, Express.
*   **AI:** Mistral AI (`mistral-large-latest` SDK).
