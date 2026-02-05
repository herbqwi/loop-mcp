import * as fs from "fs";
import * as path from "path";

export interface Task {
  id: string;
  text: string;
  createdAt: string;
}

interface QueueData {
  tasks: Task[];
}

/**
 * Get the project root directory (where queue.json should live)
 */
function getProjectRoot(): string {
  // import.meta.dirname gives us the directory of this source file (src/)
  // Go up one level to get the project root
  return path.resolve(import.meta.dirname, "..");
}

const DEFAULT_QUEUE_FILENAME = "queue.json";

/**
 * Get the queue file path from env var or use default
 */
export function getQueuePath(overridePath?: string): string {
  if (overridePath) {
    return path.resolve(overridePath);
  }
  if (process.env.TEST_MCP_QUEUE_PATH) {
    return path.resolve(process.env.TEST_MCP_QUEUE_PATH);
  }
  // Default: resolve relative to project root, not CWD
  return path.join(getProjectRoot(), DEFAULT_QUEUE_FILENAME);
}

/**
 * Get the lock file path for a given queue path
 */
function getLockPath(queuePath: string): string {
  return queuePath + ".lock";
}

/**
 * Get the wake signal file path
 */
function getWakeSignalPath(queuePath: string): string {
  return queuePath + ".wake";
}

/**
 * Signal that a new task was added (creates wake file)
 */
export function signalNewTask(queuePath?: string): void {
  const resolvedPath = getQueuePath(queuePath);
  const wakePath = getWakeSignalPath(resolvedPath);
  try {
    fs.writeFileSync(wakePath, Date.now().toString(), "utf-8");
  } catch {
    // Ignore errors - best effort signaling
  }
}

/**
 * Check if there's a wake signal and clear it
 */
export function checkAndClearWakeSignal(queuePath?: string): boolean {
  const resolvedPath = getQueuePath(queuePath);
  const wakePath = getWakeSignalPath(resolvedPath);
  try {
    if (fs.existsSync(wakePath)) {
      fs.unlinkSync(wakePath);
      return true;
    }
  } catch {
    // Ignore errors
  }
  return false;
}

/**
 * Acquire a lock on the queue file
 * Uses exclusive file creation to prevent concurrent access
 */
async function acquireLock(
  queuePath: string,
  maxRetries = 50,
  retryDelayMs = 100
): Promise<number> {
  const lockPath = getLockPath(queuePath);

  for (let i = 0; i < maxRetries; i++) {
    try {
      // Try to create lock file exclusively
      const fd = fs.openSync(lockPath, "wx");
      return fd;
    } catch (err: any) {
      if (err.code === "EEXIST") {
        // Lock exists, wait and retry
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        continue;
      }
      throw err;
    }
  }

  throw new Error(`Failed to acquire lock after ${maxRetries} retries`);
}

/**
 * Release the lock
 */
function releaseLock(fd: number, queuePath: string): void {
  const lockPath = getLockPath(queuePath);
  try {
    fs.closeSync(fd);
  } catch {
    // Ignore close errors
  }
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // Ignore unlink errors
  }
}

/**
 * Read the queue data from file
 */
function readQueueData(queuePath: string): QueueData {
  try {
    const content = fs.readFileSync(queuePath, "utf-8");
    const data = JSON.parse(content) as QueueData;
    if (!Array.isArray(data.tasks)) {
      return { tasks: [] };
    }
    return data;
  } catch (err: any) {
    if (err.code === "ENOENT") {
      return { tasks: [] };
    }
    throw err;
  }
}

/**
 * Write the queue data to file
 */
function writeQueueData(queuePath: string, data: QueueData): void {
  const dir = path.dirname(queuePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(queuePath, JSON.stringify(data, null, 2), "utf-8");
}

/**
 * Generate a simple unique ID
 */
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

/**
 * Add a task to the queue
 */
export async function addTask(text: string, queuePath?: string): Promise<Task> {
  const resolvedPath = getQueuePath(queuePath);
  const lockFd = await acquireLock(resolvedPath);

  try {
    const data = readQueueData(resolvedPath);
    const task: Task = {
      id: generateId(),
      text,
      createdAt: new Date().toISOString(),
    };
    data.tasks.push(task);
    writeQueueData(resolvedPath, data);
    // Signal waiting MCP servers that a new task is available
    signalNewTask(resolvedPath);
    return task;
  } finally {
    releaseLock(lockFd, resolvedPath);
  }
}

/**
 * List all tasks in the queue
 */
export async function listTasks(queuePath?: string): Promise<Task[]> {
  const resolvedPath = getQueuePath(queuePath);
  const lockFd = await acquireLock(resolvedPath);

  try {
    const data = readQueueData(resolvedPath);
    return data.tasks;
  } finally {
    releaseLock(lockFd, resolvedPath);
  }
}

/**
 * Pop the first task from the queue (FIFO)
 */
export async function popTask(queuePath?: string): Promise<Task | null> {
  const resolvedPath = getQueuePath(queuePath);
  const lockFd = await acquireLock(resolvedPath);

  try {
    const data = readQueueData(resolvedPath);
    if (data.tasks.length === 0) {
      return null;
    }
    const task = data.tasks.shift()!;
    writeQueueData(resolvedPath, data);
    return task;
  } finally {
    releaseLock(lockFd, resolvedPath);
  }
}

/**
 * Remove a specific task by ID
 */
export async function removeTask(
  id: string,
  queuePath?: string
): Promise<boolean> {
  const resolvedPath = getQueuePath(queuePath);
  const lockFd = await acquireLock(resolvedPath);

  try {
    const data = readQueueData(resolvedPath);
    const index = data.tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return false;
    }
    data.tasks.splice(index, 1);
    writeQueueData(resolvedPath, data);
    return true;
  } finally {
    releaseLock(lockFd, resolvedPath);
  }
}

/**
 * Clear all tasks from the queue
 */
export async function clearTasks(queuePath?: string): Promise<number> {
  const resolvedPath = getQueuePath(queuePath);
  const lockFd = await acquireLock(resolvedPath);

  try {
    const data = readQueueData(resolvedPath);
    const count = data.tasks.length;
    data.tasks = [];
    writeQueueData(resolvedPath, data);
    return count;
  } finally {
    releaseLock(lockFd, resolvedPath);
  }
}

/**
 * Check if there are any tasks without acquiring a long lock
 */
export async function hasTask(queuePath?: string): Promise<boolean> {
  const resolvedPath = getQueuePath(queuePath);
  const lockFd = await acquireLock(resolvedPath);

  try {
    const data = readQueueData(resolvedPath);
    return data.tasks.length > 0;
  } finally {
    releaseLock(lockFd, resolvedPath);
  }
}
