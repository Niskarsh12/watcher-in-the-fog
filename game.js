const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const TILE_SIZE = 64;
const GRID_SIZE = 10;
const VISION_RADIUS = 3;

// Map: 0 = floor, 1 = wall, 2 = exit
const map = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 0, 0, 0, 1, 0, 0, 0, 2, 1],
    [1, 0, 1, 0, 1, 0, 1, 1, 0, 1],
    [1, 0, 1, 0, 0, 0, 0, 1, 0, 1],
    [1, 0, 0, 0, 1, 1, 0, 0, 0, 1],
    [1, 1, 1, 0, 0, 0, 0, 1, 0, 1],
    [1, 0, 0, 0, 1, 1, 0, 1, 0, 1],
    [1, 0, 1, 0, 1, 0, 0, 0, 0, 1],
    [1, 0, 0, 0, 0, 0, 1, 1, 0, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
];

let player = { x: 1, y: 1 };
let watcher = { x: 8, y: 8 };

let turn = 1;
let noises = []; // {x, y, age}

let aiMemory = {
    predictedPlayerLocation: null,
    confidence: 0,
    action: "",
    reasoning: "Waiting for game to begin...",
    knownExit: null,
    knownPlayer: null
};

// --- Real-time Systems ---
let gameOver = false;
let lastAITickTime = 0;
const AI_TICK_RATE = 1000; // AI moves/evaluates every 1000ms
let isAIFetching = false;
let gameLoopId = null;

// Drawing Configuration
const COLORS = {
    floor: '#0c0c0e',
    wall: '#1a1c23',
    wallHighlight: '#2a2f3a',
    playerCore: '#ffffff',
    playerGlow: '255, 255, 255',
    watcherCore: '#ff2222',
    watcherGlow: '255, 30, 30',
    exit: '#00ffff',
    exitGlow: '0, 255, 255',
    fog: 'rgba(5, 5, 8, 0.95)',
    prediction: (confidence) => `rgba(255, 0, 0, ${(confidence || 0) * 0.4})`
};

function isWall(x, y) {
    if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) return true;
    return map[y][x] === 1;
}

function dist(x1, y1, x2, y2) {
    return Math.abs(x1 - x2) + Math.abs(y1 - y2);
}

function hasLineOfSight(x1, y1, x2, y2, radius) {
    if (dist(x1, y1, x2, y2) > radius) return false;

    // Bresenham's line algorithm
    let x = x1, y = y1;
    let dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
    let sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
    let err = dx - dy;

    while (true) {
        if (x === x2 && y === y2) return true;
        if (x !== x1 || y !== y1) {
            if (isWall(x, y)) return false;
        }
        let e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x += sx; }
        if (e2 < dx) { err += dx; y += sy; }
    }
}

function processAITurnRequest() {
    if (gameOver || isAIFetching) return;
    isAIFetching = true;
    updateUI();

    // Build Perception JSON
    let visibleTiles = [];
    let playerVis = hasLineOfSight(watcher.x, watcher.y, player.x, player.y, VISION_RADIUS);

    for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
            if (hasLineOfSight(watcher.x, watcher.y, x, y, VISION_RADIUS)) {
                visibleTiles.push({ x, y, type: map[y][x] === 1 ? 'wall' : (map[y][x] === 2 ? 'exit' : 'floor') });
                if (map[y][x] === 2) aiMemory.knownExit = { x, y };
            }
        }
    }

    if (playerVis) {
        aiMemory.knownPlayer = { x: player.x, y: player.y };
    } else {
        aiMemory.knownPlayer = null;
    }

    let activeNoises = noises.filter(n => n.age < 2);
    let lastHeardNoise = null;
    let closestNoiseDist = Infinity;

    activeNoises.forEach(n => {
        let d = dist(watcher.x, watcher.y, n.x, n.y);
        if (d < closestNoiseDist) {
            closestNoiseDist = d;
            lastHeardNoise = { x: n.x, y: n.y };
        }
    });

    const perception = {
        turn: turn,
        watcherPosition: { x: watcher.x, y: watcher.y },
        visibleTiles: visibleTiles,
        lastHeardNoise: lastHeardNoise,
        lastSeenPlayerLocation: aiMemory.knownPlayer,
        mapSize: { width: GRID_SIZE, height: GRID_SIZE }
    };

    // Check for "Instant Catch" (within 2 tiles and visible)
    if (playerVis && dist(watcher.x, watcher.y, player.x, player.y) <= 2) {
        aiMemory.action = 'MOVE_TOWARDS_PLAYER';
        aiMemory.predictedPlayerLocation = { x: player.x, y: player.y };
        aiMemory.confidence = 1;
        aiMemory.reasoning = 'Target acquired in immediate vicinity. Engaging.';

        let nextStep = getStepTowards(watcher.x, watcher.y, player.x, player.y);
        if (nextStep) {
            watcher.x = nextStep.x;
            watcher.y = nextStep.y;
        } else {
            // Fallback if exactly 1 tile away and direct step fails for some reason
            let dx = player.x - watcher.x;
            let dy = player.y - watcher.y;
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx === 0 || dy === 0)) {
                watcher.x += dx;
                watcher.y += dy;
            }
        }

        finishAITurn();
        return;
    }

    fetch('http://localhost:3000/ai-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(perception)
    })
        .then(async res => {
            if (!res.ok) {
                let txt = await res.text();
                throw new Error(txt || res.statusText);
            }
            return res.json();
        })
        .then(data => {
            if (data.predictedPlayerLocation) aiMemory.predictedPlayerLocation = data.predictedPlayerLocation;
            aiMemory.confidence = data.confidence || 0;
            aiMemory.action = data.action || "STAY";
            aiMemory.reasoning = data.reasoning || "Moving";
            executeAIAction(aiMemory.action);
        })
        .catch(err => {
            console.error("AI fetch failed:", err);
            aiMemory.reasoning = "Error connecting to backend (" + err.message + "). Skipping turn.";
            finishAITurn();
        });
}

function getStepTowards(fromX, fromY, toX, toY) {
    let dx = toX - fromX;
    let dy = toY - fromY;

    if (Math.abs(dx) > Math.abs(dy)) {
        let nx = fromX + Math.sign(dx);
        if (!isWall(nx, fromY)) return { x: nx, y: fromY };
        let ny = fromY + Math.sign(dy);
        if (dy !== 0 && !isWall(fromX, ny)) return { x: fromX, y: ny };
    } else {
        let ny = fromY + Math.sign(dy);
        if (!isWall(fromX, ny)) return { x: fromX, y: ny };
        let nx = fromX + Math.sign(dx);
        if (dx !== 0 && !isWall(nx, fromY)) return { x: nx, y: fromY };
    }
    return null;
}

function executeAIAction(action) {
    let nx = watcher.x, ny = watcher.y;

    if (action === "MOVE_UP") ny--;
    if (action === "MOVE_DOWN") ny++;
    if (action === "MOVE_LEFT") nx--;
    if (action === "MOVE_RIGHT") nx++;

    if (action === "INVESTIGATE_NOISE") {
        let activeNoises = noises.filter(n => n.age < 2);
        if (activeNoises.length > 0) {
            let latest = activeNoises[activeNoises.length - 1];
            let nextStep = getStepTowards(watcher.x, watcher.y, latest.x, latest.y);
            if (nextStep) { nx = nextStep.x; ny = nextStep.y; }
        }
    }

    if (action === "GUARD_EXIT" && aiMemory.knownExit) {
        let nextStep = getStepTowards(watcher.x, watcher.y, aiMemory.knownExit.x, aiMemory.knownExit.y);
        if (nextStep) { nx = nextStep.x; ny = nextStep.y; }

        if (dist(watcher.x, watcher.y, aiMemory.knownExit.x, aiMemory.knownExit.y) <= 1) {
            nx = watcher.x; ny = watcher.y; // stay near exit
        }
    }

    if (!isWall(nx, ny)) {
        watcher.x = nx;
        watcher.y = ny;
    }

    finishAITurn();
}

function finishAITurn() {
    if (watcher.x === player.x && watcher.y === player.y) {
        gameOver = true;
        updateUI();
        render();
        return;
    }

    // Age noises that the AI heard to slowly forget them
    noises.forEach(n => n.age++);
    turn++;
    isAIFetching = false;
}

function playerMove(dx, dy, sprint) {
    if (gameOver) return;

    let steps = sprint ? 2 : 1;
    let moved = false;

    for (let i = 0; i < steps; i++) {
        let nx = player.x + dx;
        let ny = player.y + dy;
        if (!isWall(nx, ny)) {
            player.x = nx;
            player.y = ny;
            moved = true;
        } else {
            break;
        }
    }

    if (moved) {
        if (sprint) noises.push({ x: player.x, y: player.y, age: 0 });

        if (map[player.y][player.x] === 2) {
            gameOver = true;
            updateUI();
            render();
            return;
        }

        if (player.x === watcher.x && player.y === watcher.y) {
            gameOver = true;
            updateUI();
            render();
            return;
        }
    }
}

function playerThrow(x, y) {
    if (gameOver) return;
    if (hasLineOfSight(player.x, player.y, x, y, VISION_RADIUS) && !isWall(x, y)) {
        noises.push({ x, y, age: 0 });
    }
}

window.addEventListener('keydown', (e) => {
    let dx = 0, dy = 0;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') dy = -1;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') dy = 1;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') dx = -1;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') dx = 1;

    if (dx !== 0 || dy !== 0) {
        playerMove(dx, dy, e.shiftKey);
    }
});

canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / TILE_SIZE);
    const y = Math.floor((e.clientY - rect.top) / TILE_SIZE);
    playerThrow(x, y);
});

function updateUI() {
    document.getElementById('turn-val').innerText = turn;

    let statusEl = document.getElementById('status-message');
    if (gameOver) {
        if (map[player.y][player.x] === 2) {
            statusEl.innerText = "ESCAPED! Player Wins!";
            statusEl.style.color = "#00ff00";
        } else {
            statusEl.innerText = "CAUGHT! Watcher Wins!";
            statusEl.style.color = "#ff0000";
        }
    } else {
        statusEl.innerText = isAIFetching ? "Watcher is thinking..." : "Watcher is patrolling...";
        statusEl.style.color = isAIFetching ? "#ff4444" : "#ffaaaa";
    }

    if (aiMemory.reasoning) {
        document.getElementById('ai-reasoning-text').innerText = `"${aiMemory.reasoning}"`;
        document.getElementById('ai-action-text').innerText = `Action: ${aiMemory.action}`;
    }
}

function drawRect(x, y, size, fillSelector) {
    let padding = (TILE_SIZE - size) / 2;
    ctx.fillStyle = fillSelector;
    ctx.fillRect(x * TILE_SIZE + padding, y * TILE_SIZE + padding, size, size);
}

function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const time = Date.now();
    const pulseFast = (Math.sin(time / 200) + 1) / 2; // 0 to 1
    const pulseSlow = (Math.sin(time / 800) + 1) / 2;

    for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
            drawRect(x, y, TILE_SIZE, COLORS.floor);

            if (map[y][x] === 1) {
                // Draw better walls
                ctx.fillStyle = COLORS.wall;
                ctx.fillRect(x * TILE_SIZE + 1, y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
                ctx.fillStyle = COLORS.wallHighlight;
                ctx.fillRect(x * TILE_SIZE + 4, y * TILE_SIZE + 4, TILE_SIZE - 8, TILE_SIZE - 8);
            } else if (map[y][x] === 2) {
                // Exit with glow
                ctx.shadowColor = `rgba(${COLORS.exitGlow}, ${0.5 + pulseSlow * 0.5})`;
                ctx.shadowBlur = 15;
                drawRect(x, y, TILE_SIZE * 0.7, COLORS.exit);
                ctx.shadowBlur = 0;
            }

            let noiseHere = noises.find(n => n.x === x && n.y === y && n.age < 2);
            if (noiseHere) {
                let alpha = noiseHere.age === 0 ? 0.8 : 0.4;
                ctx.strokeStyle = `rgba(255, 255, 100, ${alpha * pulseFast})`;
                ctx.lineWidth = 2 + (pulseFast * 2);
                let pad = 8;
                ctx.strokeRect(x * TILE_SIZE + pad, y * TILE_SIZE + pad, TILE_SIZE - pad * 2, TILE_SIZE - pad * 2);
            }
        }
    }

    // Fog of war
    if (!gameOver) {
        for (let y = 0; y < GRID_SIZE; y++) {
            for (let x = 0; x < GRID_SIZE; x++) {
                if (!hasLineOfSight(player.x, player.y, x, y, VISION_RADIUS)) {
                    // Try to soften edges by creating a gradient rect, or just standard rect
                    drawRect(x, y, TILE_SIZE, COLORS.fog);
                }
            }
        }
    }

    // Entities (After fog, if visible)
    if (hasLineOfSight(player.x, player.y, watcher.x, watcher.y, VISION_RADIUS) || gameOver) {
        ctx.shadowColor = `rgba(${COLORS.watcherGlow}, ${0.6 + pulseFast * 0.4})`;
        ctx.shadowBlur = 20;
        drawRect(watcher.x, watcher.y, TILE_SIZE * 0.55, COLORS.watcherCore);
        ctx.shadowBlur = 0;
    }

    ctx.shadowColor = `rgba(${COLORS.playerGlow}, ${0.6 + pulseSlow * 0.4})`;
    ctx.shadowBlur = 15;
    drawRect(player.x, player.y, TILE_SIZE * 0.55, COLORS.playerCore);
    ctx.shadowBlur = 0;

    // Draw Belief Overlay (over fog)
    if (aiMemory.predictedPlayerLocation && aiMemory.confidence > 0) {
        let px = aiMemory.predictedPlayerLocation.x;
        let py = aiMemory.predictedPlayerLocation.y;
        if (px >= 0 && px < GRID_SIZE && py >= 0 && py < GRID_SIZE) {
            drawRect(px, py, TILE_SIZE, COLORS.prediction(aiMemory.confidence));
        }
    }
}

function gameLoop(timestamp) {
    if (!lastAITickTime) lastAITickTime = timestamp;

    if (!gameOver) {
        // Did the player walk directly into the watcher between ticks?
        if (player.x === watcher.x && player.y === watcher.y) {
            gameOver = true;
        } else {
            // Check real-time timer for AI move
            if (timestamp - lastAITickTime > AI_TICK_RATE) {
                lastAITickTime = timestamp;
                processAITurnRequest();
            }
        }
    }

    updateUI();
    render();

    if (!gameOver) {
        gameLoopId = requestAnimationFrame(gameLoop);
    } else {
        updateUI();
        render();
    }
}

// Start Game
requestAnimationFrame(gameLoop);
