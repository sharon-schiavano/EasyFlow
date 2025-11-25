import React, { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { Card, Row, Col, Input, Button, Space, message, Drawer, Spin, Alert, Modal } from "antd";
import ReactFlow, {
    MiniMap,
    Controls,
    Background,
    useEdgesState,
    useNodesState,
    MarkerType,
    type Edge,
    ConnectionMode,
    applyEdgeChanges,
    type EdgeChange,
    addEdge,
    type Connection,
} from "reactflow";
import "reactflow/dist/style.css";
import { api } from "../lib/api";
import { useNavigate, useParams } from "react-router-dom";
import { Handle, Position } from "reactflow";
import {
    ApiOutlined,
    CodeOutlined,
    BranchesOutlined,
    SplitCellsOutlined,
    ClockCircleOutlined,
    CloudOutlined,
    ForkOutlined,
    InteractionOutlined,
    NodeIndexOutlined,
    PoweroffOutlined,
    PlayCircleOutlined,
    StopOutlined,
    SaveOutlined,
    ReloadOutlined,
} from "@ant-design/icons";
import { flushSync } from "react-dom";

// ============================================================================
// TYPES & CONSTANTS
// ============================================================================

export const TASK_TYPES = [
    "SIMPLE",
    "HTTP",
    "FORK_JOIN",
    "DECISION",
    "EVENT",
    "WAIT",
    "LAMBDA",
    "SUB_WORKFLOW",
    "COMPENSATION",
] as const;

export type TaskType =
    | typeof TASK_TYPES[number]
    | "JOIN"
    | "TERMINATE"
    | "START"
    | "END";

const TASK_TEMPLATES: Record<TaskType, any> = {
    SIMPLE: {
        type: "SIMPLE",
        inputParameters: {},
        startDelay: 0,
        optional: false,
    },
    HTTP: {
        type: "HTTP",
        inputParameters: {
            http_request: {
                uri: "https://api.example.com",
                method: "GET",
                headers: {},
                body: {},
            },
        },
        startDelay: 0,
        optional: false,
    },
    WAIT: {
        type: "WAIT",
        inputParameters: {
            duration: "1m",
        },
    },
    LAMBDA: {
        type: "LAMBDA",
        inputParameters: {
            scriptExpression: "return $.input * 2;",
        },
    },
    EVENT: {
        type: "EVENT",
        sink: "conductor",
        inputParameters: {},
    },
    SUB_WORKFLOW: {
        type: "SUB_WORKFLOW",
        subWorkflowParam: {
            name: "child_workflow",
            version: 1,
        },
    },
    FORK_JOIN: {
        type: "FORK_JOIN",
        forkTasks: [
            [
                {
                    name: "branchA",
                    taskReferenceName: "branchA_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
            [
                {
                    name: "branchB",
                    taskReferenceName: "branchB_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
        ],
        joinOn: ["branchA_ref", "branchB_ref"],
    },
    DECISION: {
        type: "DECISION",
        caseValueParam: "status",
        decisionCases: {
            success: [
                {
                    name: "successTask",
                    taskReferenceName: "success_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
            failure: [
                {
                    name: "failureTask",
                    taskReferenceName: "failure_ref",
                    type: "SIMPLE",
                    inputParameters: {},
                },
            ],
        },
        defaultCase: [
            {
                name: "defaultTask",
                taskReferenceName: "default_ref",
                type: "SIMPLE",
                inputParameters: {},
            },
        ],
    },
    COMPENSATION: {
        type: "COMPENSATION",
        compensationFor: "previous_task_ref",
    },
    JOIN: { type: "JOIN", joinOn: [] },
    TERMINATE: { type: "TERMINATE", inputParameters: {} },
    START: { type: "START" },
    END: { type: "END" },
};

const WF_DEFAULT = {
    name: "",
    description: "Edit or extend this sample workflow",
    version: 1,
    tasks: [],
    inputParameters: [],
    outputParameters: {},
    schemaVersion: 2,
    restartable: true,
    workflowStatusListenerEnabled: false,
    ownerEmail: "example@lanificiodigitale.com",
    timeoutPolicy: "ALERT_ONLY",
    timeoutSeconds: 0,
};

const EDGE_STYLE = {
    type: "smoothstep" as const,
    animated: true,
    markerEnd: { type: MarkerType.ArrowClosed },
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

const makeEdge = (source: string, target: string, extra: any = {}): Edge => ({
    id: `e-${source}->${target}`,
    source,
    target,
    ...EDGE_STYLE,
    ...extra,
});

const dedupeEdges = (list: Edge[]): Edge[] => {
    const seen = new Set<string>();
    return list.filter((e) => {
        const k = `${e.source}->${e.target}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
};

const sanitizeEdges = (nodesArr: any[], edgesArr: Edge[]): Edge[] => {
    const ids = new Set(nodesArr.map((n: any) => n.id));
    return edgesArr.filter((e: Edge) => ids.has(e.source) && ids.has(e.target));
};

const orderTasksFromGraph = (
    nodes: any[],
    edges: { source: string; target: string }[]
) => {
    const tasks = nodes.filter(n => n.id !== "start" && n.id !== "end");
    
    if (tasks.length === 0) return [];
    
    const idSet = new Set(tasks.map(t => t.id));
    const incoming = new Map<string, number>();
    const nexts = new Map<string, string[]>();

    tasks.forEach(n => {
        incoming.set(n.id, 0);
        nexts.set(n.id, []);
    });

    edges.forEach(e => {
        if (idSet.has(e.source) && idSet.has(e.target)) {
            incoming.set(e.target, (incoming.get(e.target) || 0) + 1);
            const nextList = nexts.get(e.source);
            if (nextList) {
                nextList.push(e.target);
            }
        }
    });

    // Topological sort
    const queue: string[] = [];
    const ordered: any[] = [];

    // Find starting nodes (no incoming edges)
    tasks.forEach(n => {
        if ((incoming.get(n.id) || 0) === 0) {
            queue.push(n.id);
        }
    });

    // Add node connected to start
    const startConnected = edges.find(e => e.source === "start" && idSet.has(e.target));
    if (startConnected && !queue.includes(startConnected.target)) {
        queue.unshift(startConnected.target);
    }

    const visited = new Set<string>();

    while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        
        visited.add(current);
        const node = tasks.find(n => n.id === current);
        if (node) {
            ordered.push(node);
        }

        const neighbors = nexts.get(current) || [];
        neighbors.forEach(neighbor => {
            const count = incoming.get(neighbor) || 0;
            incoming.set(neighbor, count - 1);
            if (count - 1 === 0 && !visited.has(neighbor)) {
                queue.push(neighbor);
            }
        });
    }

    // Add any remaining unvisited nodes
    tasks.forEach(n => {
        if (!visited.has(n.id)) {
            ordered.push(n);
        }
    });

    return ordered;
};

// ============================================================================
// NODE COMPONENTS
// ============================================================================

const nodeColor = (type?: TaskType) => {
    switch (type) {
        case "SIMPLE": return "rgba(145, 213, 255, 0.65)";
        case "HTTP": return "rgba(183, 235, 143, 0.65)";
        case "FORK_JOIN": return "rgba(255, 214, 102, 0.65)";
        case "DECISION": return "rgba(255, 163, 158, 0.65)";
        case "COMPENSATION": return "rgba(211, 173, 247, 0.65)";
        case "WAIT": return "rgba(240, 240, 240, 0.65)";
        case "EVENT": return "rgba(255, 173, 210, 0.65)";
        case "JOIN": return "rgba(250, 173, 20, 0.65)";
        case "TERMINATE": return "rgba(255, 77, 79, 0.65)";
        case "START": return "rgba(82, 196, 26, 0.65)";
        case "END": return "rgba(24, 144, 255, 0.65)";
        default: return "rgba(230, 247, 255, 0.65)";
    }
};

const typeIcons: Record<TaskType, React.ReactNode> = {
    SIMPLE: <CodeOutlined style={{ color: "#003a8c", fontSize: 20 }} />,
    HTTP: <ApiOutlined style={{ color: "#135200", fontSize: 20 }} />,
    FORK_JOIN: <ForkOutlined style={{ color: "#faad14" }} />,
    DECISION: <SplitCellsOutlined style={{ color: "#f5222d" }} />,
    EVENT: <InteractionOutlined style={{ color: "#eb2f96" }} />,
    WAIT: <ClockCircleOutlined style={{ color: "#595959" }} />,
    LAMBDA: <CloudOutlined style={{ color: "#13c2c2" }} />,
    SUB_WORKFLOW: <BranchesOutlined style={{ color: "#722ed1" }} />,
    COMPENSATION: <BranchesOutlined style={{ color: "#531dab" }} />,
    JOIN: <NodeIndexOutlined style={{ color: "#faad14", fontSize: 20 }} />,
    TERMINATE: <PoweroffOutlined style={{ color: "#ff4d4f", fontSize: 20 }} />,
    START: <PlayCircleOutlined style={{ color: "#52c41a", fontSize: 20 }} />,
    END: <StopOutlined style={{ color: "#1890ff", fontSize: 20 }} />,
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export default function WorkflowDefinitionEditor() {
    const navigate = useNavigate();
    const { name } = useParams();
    const isEdit = !!name;

    // State
    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges] = useEdgesState([]);
    const [jsonText, setJsonText] = useState(() => JSON.stringify(WF_DEFAULT, null, 2));
    const [editMode, setEditMode] = useState<"json" | "graph">("json");
    const [jsonErr, setJsonErr] = useState<{ msg: string; line: number; col: number } | null>(null);
    const [isDrawerOpen, setDrawerOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [isDirty, setIsDirty] = useState(false);

    // Refs
    const loadedRef = useRef(false);
    const initialLoadRef = useRef(true);
    const nodePositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
    const syncingRef = useRef(false);

    // ========================================================================
    // LOAD WORKFLOW
    // ========================================================================

    useEffect(() => {
        if (!name || loadedRef.current) return;
        loadedRef.current = true;

        const loadWorkflow = async () => {
            setLoading(true);
            try {
                const { data } = await api.get(`/metadata/workflow/${encodeURIComponent(name)}`);
                const jsonStr = JSON.stringify(data, null, 2);
                
                flushSync(() => {
                    setJsonText(jsonStr);
                    setJsonErr(null);
                });
                
                // Parse and build graph
                const { nodes: gNodes, edges: gEdges } = parseWorkflowJson(data);
                initializeGraph(gNodes, gEdges);
                
                message.success("Workflow loaded successfully");
            } catch (err: any) {
                const errorMsg = err.response?.data?.message || err.message || "Failed to load workflow";
                message.error(errorMsg);
                console.error("Load error:", err);
            } finally {
                setLoading(false);
                initialLoadRef.current = false;
            }
        };

        loadWorkflow();
    }, [name]);

    // ========================================================================
    // INITIALIZE GRAPH
    // ========================================================================

    const initializeGraph = useCallback((gNodes: any[], gEdges: any[]) => {
        const startPos = { x: 50, y: 50 };
        const endPos = { x: 450, y: Math.max(200, gNodes.length * 120) };

        const baseNodes = [
            {
                id: "start",
                position: startPos,
                data: { label: "Start", taskType: "START" },
                type: "input",
                draggable: true, // Modificato: ora è draggabile
            },
            ...gNodes,
            {
                id: "end",
                position: endPos,
                data: { label: "End", taskType: "END" },
                type: "output",
                draggable: true, // Modificato: ora è draggabile
            },
        ];

        // Create edges: start -> first task, sequential connections, last task -> end
        const withBounds: any[] = [];
        
        // Connect start to first task
        if (gNodes.length > 0) {
            withBounds.push(makeEdge("start", gNodes[0].id));
        }
        
        // Add all workflow edges
        withBounds.push(...gEdges);
        
        // Connect last task to end
        if (gNodes.length > 0) {
            // Find tasks that have no outgoing edges (leaf tasks)
            const taskIds = new Set(gNodes.map(n => n.id));
            const tasksWithOutgoing = new Set(gEdges.map(e => e.source));
            const leafTasks = gNodes.filter(n => !tasksWithOutgoing.has(n.id));
            
            // Connect all leaf tasks to end
            leafTasks.forEach(leafTask => {
                withBounds.push(makeEdge(leafTask.id, "end"));
            });
        }

        const cleaned = dedupeEdges(sanitizeEdges(baseNodes, withBounds));

        flushSync(() => {
            setNodes(baseNodes);
            setEdges(cleaned);
        });

        // Store initial positions
        baseNodes.forEach(n => {
            if (n.position) {
                nodePositionsRef.current.set(n.id, n.position);
            }
        });
    }, [setNodes, setEdges]);

    // ========================================================================
    // PARSE WORKFLOW JSON - FIXED SEQUENTIAL CONNECTIONS
    // ========================================================================

    const parseWorkflowJson = useCallback((workflowJson: any) => {
        if (!workflowJson || !Array.isArray(workflowJson.tasks)) {
            return { nodes: [], edges: [] };
        }

        const allNodes: any[] = [];
        const allEdges: any[] = [];
        let yOffset = 120;
        const xBase = 250;
        const ySpacing = 120;

        // Map to track all tasks by reference
        const taskMap = new Map<string, any>();
        const processedRefs = new Set<string>();

        // Recursive function to collect all tasks
        const collectAllTasks = (tasks: any[]) => {
            tasks.forEach(task => {
                if (task.taskReferenceName) {
                    taskMap.set(task.taskReferenceName, task);
                }

                // Collect nested tasks
                if (task.type === "FORK_JOIN" && Array.isArray(task.forkTasks)) {
                    task.forkTasks.forEach((branch: any[]) => {
                        if (Array.isArray(branch)) collectAllTasks(branch);
                    });
                }

                if (task.type === "DECISION") {
                    if (task.decisionCases) {
                        Object.values(task.decisionCases).forEach((caseTasks: any) => {
                            if (Array.isArray(caseTasks)) collectAllTasks(caseTasks);
                        });
                    }
                    if (Array.isArray(task.defaultCase)) {
                        collectAllTasks(task.defaultCase);
                    }
                }
            });
        };

        collectAllTasks(workflowJson.tasks);

        // Create nodes for all tasks
        const createNodes = (tasks: any[], xOffset: number = 0) => {
            tasks.forEach(task => {
                const taskId = task.taskReferenceName;
                if (!taskId || processedRefs.has(taskId)) return;

                processedRefs.add(taskId);
                const savedPos = nodePositionsRef.current.get(taskId);

                allNodes.push({
                    id: taskId,
                    type: "taskNode",
                    position: savedPos || { x: xBase + xOffset, y: yOffset },
                    data: {
                        label: task.name || taskId,
                        taskType: task.type || "SIMPLE",
                        referenceName: taskId,
                    },
                });

                if (!savedPos) yOffset += ySpacing;

                // Create nodes for nested tasks
                if (task.type === "FORK_JOIN" && Array.isArray(task.forkTasks)) {
                    task.forkTasks.forEach((branch: any[], idx: number) => {
                        if (Array.isArray(branch)) {
                            const branchOffset = (idx - (task.forkTasks.length - 1) / 2) * 200;
                            createNodes(branch, branchOffset);
                        }
                    });
                }

                if (task.type === "DECISION") {
                    let caseIdx = 0;
                    const totalCases = task.decisionCases ? Object.keys(task.decisionCases).length : 0;

                    if (task.decisionCases) {
                        Object.values(task.decisionCases).forEach((caseTasks: any) => {
                            if (Array.isArray(caseTasks)) {
                                const branchOffset = (caseIdx - totalCases / 2) * 200;
                                createNodes(caseTasks, branchOffset);
                                caseIdx++;
                            }
                        });
                    }

                    if (Array.isArray(task.defaultCase)) {
                        const branchOffset = 250;
                        createNodes(task.defaultCase, branchOffset);
                    }
                }
            });
        };

        // Create edges based on workflow structure
        const createEdges = (tasks: any[], nextTaskRef?: string) => {
            for (let i = 0; i < tasks.length; i++) {
                const task = tasks[i];
                const taskId = task.taskReferenceName;
                if (!taskId) continue;

                // Determine next task
                let nextTask: string | undefined;
                if (i < tasks.length - 1) {
                    nextTask = tasks[i + 1].taskReferenceName;
                } else {
                    nextTask = nextTaskRef; // Use provided next task (for nested structures)
                }

                if (task.type === "DECISION") {
                    // Connect DECISION node to all case branches
                    if (task.decisionCases) {
                        Object.values(task.decisionCases).forEach((caseTasks: any) => {
                            if (Array.isArray(caseTasks) && caseTasks.length > 0) {
                                const firstInCase = caseTasks[0].taskReferenceName;
                                if (firstInCase) {
                                    allEdges.push(makeEdge(taskId, firstInCase));
                                }
                                // Recursively create edges within case, connecting last to nextTask
                                createEdges(caseTasks, nextTask);
                            }
                        });
                    }

                    // Connect default case
                    if (Array.isArray(task.defaultCase) && task.defaultCase.length > 0) {
                        const firstInDefault = task.defaultCase[0].taskReferenceName;
                        if (firstInDefault) {
                            allEdges.push(makeEdge(taskId, firstInDefault));
                        }
                        createEdges(task.defaultCase, nextTask);
                    }

                    // Don't create sequential edge from DECISION itself
                    continue;
                }

                if (task.type === "FORK_JOIN") {
                    // Connect FORK_JOIN node to all fork branches
                    if (Array.isArray(task.forkTasks)) {
                        task.forkTasks.forEach((branch: any[]) => {
                            if (Array.isArray(branch) && branch.length > 0) {
                                const firstInBranch = branch[0].taskReferenceName;
                                if (firstInBranch) {
                                    allEdges.push(makeEdge(taskId, firstInBranch));
                                }
                                // Recursively create edges within branch
                                createEdges(branch, nextTask);
                            }
                        });
                    }
                    continue;
                }

                // For regular tasks, create sequential edge
                if (nextTask) {
                    allEdges.push(makeEdge(taskId, nextTask));
                }
            }
        };

        // Process all tasks
        createNodes(workflowJson.tasks);
        createEdges(workflowJson.tasks);

        return { nodes: allNodes, edges: dedupeEdges(allEdges) };
    }, []);

    // ========================================================================
    // SAFE JSON PARSE
    // ========================================================================

    const safeParseJson = useCallback((text: string) => {
        try {
            const obj = JSON.parse(text);
            setJsonErr(null);
            return obj;
        } catch (e: any) {
            const m = /position (\d+)/.exec(e.message);
            if (m) {
                const pos = Number(m[1]);
                const upto = text.slice(0, pos);
                const line = upto.split("\n").length;
                const col = pos - (upto.lastIndexOf("\n") + 1);
                setJsonErr({ msg: e.message, line, col });
            } else {
                setJsonErr({ msg: e.message, line: -1, col: -1 });
            }
            return null;
        }
    }, []);

    // ========================================================================
    // SYNC FUNCTIONS
    // ========================================================================

    const syncJsonToGraph = useCallback(() => {
        if (syncingRef.current) return;
        syncingRef.current = true;

        try {
            const wf = safeParseJson(jsonText);
            if (!wf) {
                syncingRef.current = false;
                return;
            }
            
            const { nodes: gNodes, edges: gEdges } = parseWorkflowJson(wf);
            initializeGraph(gNodes, gEdges);
            message.success("✅ Graph updated from JSON");
        } catch (err) {
            console.error("JSON to Graph sync failed:", err);
            message.error("Failed to sync JSON to graph");
        } finally {
            syncingRef.current = false;
        }
    }, [jsonText, safeParseJson, parseWorkflowJson, initializeGraph]);

    const syncGraphToJson = useCallback(() => {
        if (syncingRef.current) return;
        syncingRef.current = true;

        try {
            // Save current positions
            nodes.forEach(n => {
                if (n.position && n.id !== "start" && n.id !== "end") {
                    nodePositionsRef.current.set(n.id, n.position);
                }
            });

            const ordered = orderTasksFromGraph(nodes, edges);

            const tasks = ordered.map((n, i) => {
                const type = (n.data?.taskType as TaskType) || "SIMPLE";
                
                // 1. Crea una copia profonda del template
                const template = JSON.parse(
                    JSON.stringify(TASK_TEMPLATES[type] || TASK_TEMPLATES.SIMPLE)
                );

                // 2. Helper per rendere univoci i nomi dei task interni
                const uniqueSuffix = `_${n.id}`;
                const randomizeRef = (t: any, depth: number = 0) => {
                    if (t.taskReferenceName) {
                        // Rimuovi eventuali suffissi precedenti e aggiungi quello nuovo
                        const baseName = t.taskReferenceName.replace(/_\d+_\d+$|_[a-z]+_\d+$/g, '');
                        t.taskReferenceName = `${baseName}${uniqueSuffix}`;
                    }
                    if (t.name) {
                        // Mantieni il nome originale senza modifiche
                        const baseName = t.name.replace(/_\d+_\d+$|_[a-z]+_\d+$/g, '');
                        t.name = baseName;
                    }
                };

                // 3. Aggiorna task nidificati per evitare collisioni di nomi
                if (template.decisionCases) {
                    Object.values(template.decisionCases).forEach((caseTasks: any) => {
                        if (Array.isArray(caseTasks)) caseTasks.forEach((t: any) => randomizeRef(t));
                    });
                }
                if (Array.isArray(template.defaultCase)) {
                    template.defaultCase.forEach((t: any) => randomizeRef(t));
                }
                if (Array.isArray(template.forkTasks)) {
                    template.forkTasks.forEach((branchTasks: any) => {
                        if (Array.isArray(branchTasks)) branchTasks.forEach((t: any) => randomizeRef(t));
                    });
                }

                const baseName = n.data?.label || type.toLowerCase();
                
                return {
                    name: baseName,
                    taskReferenceName: n.id,
                    ...template,
                };
            });

            // Preserve existing workflow data if available
            let existingWorkflow = WF_DEFAULT;
            try {
                existingWorkflow = JSON.parse(jsonText);
            } catch {
                // Use default
            }

            const wf = { 
                ...existingWorkflow,
                tasks,
                name: name || existingWorkflow.name || "new_workflow"
            };
            
            const text = JSON.stringify(wf, null, 2);
            setJsonText(text);
            setJsonErr(null);
            message.success("✅ JSON updated from graph");
        } catch (err) {
            console.error("Graph to JSON sync failed:", err);
            message.error("Failed to sync graph to JSON");
        } finally {
            syncingRef.current = false;
        }
    }, [nodes, edges, name, jsonText]);

    // ========================================================================
    // AUTO-SYNC ON MODE CHANGE
    // ========================================================================

    useEffect(() => {
        if (initialLoadRef.current || syncingRef.current) return;

        if (editMode === "graph" && !jsonErr) {
            syncJsonToGraph();
        } else if (editMode === "json") {
            syncGraphToJson();
        }
    }, [editMode]);

    // ========================================================================
    // TRACK CHANGES
    // ========================================================================

    useEffect(() => {
        if (!initialLoadRef.current && !syncingRef.current) {
            setIsDirty(true);
        }
    }, [jsonText, nodes, edges]);

    // ========================================================================
    // NODE OPERATIONS
    // ========================================================================

    const onAddTask = useCallback((type: TaskType) => {
        if (type === "START" || type === "END") {
            message.info("Start/End are decorative elements");
            return;
        }

        const uniqueId = `${type.toLowerCase()}_${Date.now()}`;
        const existingTasks = nodes.filter((n) => n.id !== "start" && n.id !== "end");
        const yPos = 120 + existingTasks.length * 120;

        const newNode = {
            id: uniqueId,
            type: "taskNode",
            position: { x: 250, y: yPos },
            data: { label: type, taskType: type },
        };

        setNodes((prevNodes) => {
            const updatedNodes = [...prevNodes, newNode];
            return updatedNodes;
        });

        // Add edge
        const prev = existingTasks.at(-1);
        const newEdge = prev ? makeEdge(prev.id, uniqueId) : makeEdge("start", uniqueId);
        
        setEdges((eds) => dedupeEdges([...eds, newEdge]));
        setIsDirty(true);
        message.success(`Added ${type} task`);
    }, [nodes, setNodes, setEdges]);

    const onDeleteNode = useCallback((id: string) => {
        if (id === "start" || id === "end") return;

        setNodes((nds) => nds.filter((n) => n.id !== id));
        setEdges((eds) => {
            // Reconnect edges
            const incomingEdges = eds.filter((e) => e.target === id);
            const outgoingEdges = eds.filter((e) => e.source === id);
            const remainingEdges = eds.filter((e) => e.source !== id && e.target !== id);

            const newEdges = [...remainingEdges];
            
            // Create new edges to maintain flow
            incomingEdges.forEach(inEdge => {
                outgoingEdges.forEach(outEdge => {
                    if (inEdge.source !== outEdge.target) {
                        newEdges.push(makeEdge(inEdge.source, outEdge.target));
                    }
                });
            });

            return dedupeEdges(newEdges);
        });
        
        nodePositionsRef.current.delete(id);
        setIsDirty(true);
        message.success("Node deleted");
    }, [setNodes, setEdges]);

    // ========================================================================
    // EDGE OPERATIONS
    // ========================================================================

    const onNodesChangeSafe = useCallback((changes: any) => {
        const filtered = changes.filter(
            (c: any) => !(c.type === "remove" && (c.id === "start" || c.id === "end"))
        );
        onNodesChange(filtered);
    }, [onNodesChange]);

    const onEdgesChangeSafe = useCallback((changes: EdgeChange[]) => {
        setEdges((eds) => sanitizeEdges(nodes, applyEdgeChanges(changes, eds)));
    }, [nodes, setEdges]);

    const onConnect = useCallback((connection: Connection) => {
        setEdges((eds) => {
            const newEdge = makeEdge(connection.source as string, connection.target as string);
            return dedupeEdges([...eds, newEdge]);
        });
        setIsDirty(true);
    }, [setEdges]);

    // ========================================================================
    // SAVE WORKFLOW
    // ========================================================================

    const onSave = async () => {
        // Sync graph to JSON before saving
        if (editMode === "graph") {
            syncGraphToJson();
            // Wait for state to update
            await new Promise(resolve => setTimeout(resolve, 100));
        }

        try {
            const wf = JSON.parse(jsonText);

            // Validate
            if (!wf.tasks || wf.tasks.length === 0) {
                message.warning("⚠️ No tasks in workflow");
                return;
            }
            if (!wf.name || !wf.name.trim()) {
                message.warning("⚠️ Workflow name is required");
                return;
            }

            // Clean the payload
            const cleanTask = (task: any): any => {
                const cleaned: any = {
                    name: task.name,
                    taskReferenceName: task.taskReferenceName,
                    type: task.type,
                    inputParameters: task.inputParameters || {},
                };

                // Copy relevant fields based on type
                if (task.startDelay !== undefined) cleaned.startDelay = task.startDelay;
                if (task.optional !== undefined) cleaned.optional = task.optional;
                if (task.asyncComplete !== undefined) cleaned.asyncComplete = task.asyncComplete;

                // Type-specific fields
                switch (task.type) {
                    case "DECISION":
                        if (task.caseValueParam) cleaned.caseValueParam = task.caseValueParam;
                        if (task.decisionCases) {
                            cleaned.decisionCases = {};
                            for (const [key, value] of Object.entries(task.decisionCases)) {
                                if (Array.isArray(value)) {
                                    cleaned.decisionCases[key] = value.map(cleanTask);
                                }
                            }
                        }
                        if (Array.isArray(task.defaultCase)) {
                            cleaned.defaultCase = task.defaultCase.map(cleanTask);
                        }
                        break;

                    case "FORK_JOIN":
                        if (Array.isArray(task.forkTasks)) {
                            cleaned.forkTasks = task.forkTasks.map((branch: any[]) =>
                                Array.isArray(branch) ? branch.map(cleanTask) : []
                            );
                        }
                        if (Array.isArray(task.joinOn)) {
                            cleaned.joinOn = task.joinOn;
                        }
                        break;

                    case "JOIN":
                        if (Array.isArray(task.joinOn)) cleaned.joinOn = task.joinOn;
                        break;

                    case "HTTP":
                        if (task.http_request) cleaned.http_request = task.http_request;
                        break;

                    case "SUB_WORKFLOW":
                        if (task.subWorkflowParam) cleaned.subWorkflowParam = task.subWorkflowParam;
                        break;

                    case "EVENT":
                        if (task.sink) cleaned.sink = task.sink;
                        break;

                    case "WAIT":
                        if (task.duration) cleaned.duration = task.duration;
                        break;

                    case "LAMBDA":
                        if (task.scriptExpression) cleaned.scriptExpression = task.scriptExpression;
                        break;

                    case "COMPENSATION":
                        if (task.compensationFor) cleaned.compensationFor = task.compensationFor;
                        break;
                }

                return cleaned;
            };

            const payload: any = {
                name: wf.name,
                description: wf.description || "",
                version: wf.version || 1,
                tasks: wf.tasks.map(cleanTask),
                schemaVersion: wf.schemaVersion || 2,
                restartable: wf.restartable ?? true,
                workflowStatusListenerEnabled: wf.workflowStatusListenerEnabled ?? false,
                ownerEmail: wf.ownerEmail || "example@lanificiodigitale.com",
                timeoutPolicy: wf.timeoutPolicy || "ALERT_ONLY",
                timeoutSeconds: wf.timeoutSeconds || 0,
            };

            // Add optional fields
            if (wf.inputParameters && Array.isArray(wf.inputParameters) && wf.inputParameters.length > 0) {
                payload.inputParameters = wf.inputParameters;
            }
            if (wf.outputParameters && Object.keys(wf.outputParameters).length > 0) {
                payload.outputParameters = wf.outputParameters;
            }
            if (wf.failureWorkflow) {
                payload.failureWorkflow = wf.failureWorkflow;
            }
            if (wf.variables && Object.keys(wf.variables).length > 0) {
                payload.variables = wf.variables;
            }
            if (wf.inputTemplate && Object.keys(wf.inputTemplate).length > 0) {
                payload.inputTemplate = wf.inputTemplate;
            }

            setLoading(true);

            console.log("Sending payload:", JSON.stringify(payload, null, 2));

            // Conductor API expects an array of workflow definitions
            if (isEdit) {
                await api.put(`/metadata/workflow`, payload);
                message.success("✅ Workflow updated successfully");
            } else {
                await api.post(`/metadata/workflow`, payload);
                message.success("✅ Workflow created successfully");
            }

            setIsDirty(false);
            navigate("/definitions");
        } catch (err: any) {
            console.error("Save error:", err.response?.data || err.message);
            const errorMsg = err.response?.data?.message || "Failed to save workflow";
            const validationErrors = err.response?.data?.validationErrors;
            
            if (validationErrors && Array.isArray(validationErrors)) {
                console.error("Validation errors:", validationErrors);
                message.error(`${errorMsg}: ${validationErrors.map((e: any) => e.message || e).join(", ")}`);
            } else {
                message.error(errorMsg);
            }
        } finally {
            setLoading(false);
        }
    };

    // ========================================================================
    // CONFIRM NAVIGATION
    // ========================================================================

    const handleCancel = () => {
        if (isDirty) {
            Modal.confirm({
                title: "Unsaved Changes",
                content: "You have unsaved changes. Are you sure you want to leave?",
                onOk: () => navigate("/definitions"),
            });
        } else {
            navigate("/definitions");
        }
    };

    // ========================================================================
    // NODE TYPES
    // ========================================================================

    const nodeTypes = useMemo(() => ({
        taskNode: ({ id, data }: any) => (
            <div
                style={{
                    paddingBlock: "16px",
                    paddingInline: "18px",
                    borderRadius: 10,
                    background: nodeColor(data.taskType),
                    border: "1.5px solid rgba(0,0,0,0.1)",
                    minWidth: 160,
                    boxShadow: "0 2px 5px rgba(0,0,0,0.15)",
                    fontFamily: "Inter, sans-serif",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    position: "relative",
                    cursor: "pointer",
                    transition: "none",
                    pointerEvents: "all",
                }}
            >
                <Handle type="target" position={Position.Left} />

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ fontSize: 18 }}>
                        {typeIcons[data.taskType as TaskType] || <CodeOutlined />}
                    </div>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                        {data.label}
                    </span>
                </div>

                <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNode(id);
                    }}
                    style={{
                        position: "absolute",
                        top: 4,
                        right: 4,
                        width: 18,
                        height: 18,
                        borderRadius: "50%",
                        background: "rgba(255, 77, 79, 0.1)",
                        color: "#ff4d4f",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 600,
                        fontSize: 12,
                        lineHeight: 1,
                        cursor: "pointer",
                        transition: "background 0.2s",
                    }}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.background = "rgba(255, 77, 79, 0.2)";
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.background = "rgba(255, 77, 79, 0.1)";
                    }}
                >
                    ✕
                </div>

                <Handle type="source" position={Position.Right} />
            </div>
        ),
    }), [onDeleteNode]);

    // ========================================================================
    // STYLED EDGES
    // ========================================================================

    const styledEdges = useMemo(() => edges.map((e) => ({
        ...e,
        style: {
            stroke: e.source.includes("compensation") ? "#722ed1" : "#1890ff",
            strokeWidth: 2,
            strokeDasharray: e.source.includes("compensation") ? "5,5" : "none",
        },
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed },
    })), [edges]);

    // ========================================================================
    // RENDER
    // ========================================================================

    return (
        <Spin spinning={loading} tip="Loading workflow...">
            <Card
                title={isEdit ? `Edit Workflow: ${name}` : "New Workflow Definition"}
                extra={
                    <Space>
                        <Button
                            icon={<CodeOutlined />}
                            type={editMode === "json" ? "primary" : "default"}
                            onClick={() => setEditMode("json")}
                        >
                            JSON Mode
                        </Button>
                        <Button
                            icon={<BranchesOutlined />}
                            type={editMode === "graph" ? "primary" : "default"}
                            onClick={() => setEditMode("graph")}
                        >
                            Graph Mode
                        </Button>
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => {
                                if (editMode === "json") syncJsonToGraph();
                                else syncGraphToJson();
                            }}
                            disabled={!!jsonErr}
                        >
                            Sync
                        </Button>
                        <Button
                            type="primary"
                            icon={<SaveOutlined />}
                            onClick={onSave}
                            disabled={!!jsonErr}
                            loading={loading}
                        >
                            Save
                        </Button>
                        <Button onClick={handleCancel}>Cancel</Button>
                    </Space>
                }
            >
                {jsonErr && (
                    <Alert
                        message="JSON Validation Error"
                        description={`${jsonErr.msg} ${jsonErr.line > 0 ? `(Line ${jsonErr.line}, Col ${jsonErr.col})` : ""}`}
                        type="error"
                        closable
                        onClose={() => setJsonErr(null)}
                        style={{ marginBottom: 16 }}
                    />
                )}

                {isDirty && (
                    <Alert
                        message="Unsaved Changes"
                        description="You have unsaved changes. Don't forget to save!"
                        type="warning"
                        showIcon
                        style={{ marginBottom: 16 }}
                    />
                )}

                <Row gutter={16}>
                    {/* LEFT: GRAPH EDITOR */}
                    <Col span={editMode === "graph" ? 24 : 14}>
                        <div
                            style={{
                                height: 600,
                                border: "1px solid #eee",
                                borderRadius: 8,
                                position: "relative",
                                overflow: "hidden",
                                background: editMode === "graph" ? "#fafafa" : "#f5f5f5",
                            }}
                        >
                            {/* Palette Button */}
                            {editMode === "graph" && (
                                <Button
                                    type="default"
                                    size="small"
                                    onClick={() => setDrawerOpen(true)}
                                    icon={<BranchesOutlined />}
                                    style={{
                                        position: "absolute",
                                        top: 12,
                                        left: 12,
                                        zIndex: 10,
                                    }}
                                >
                                    Add Task
                                </Button>
                            )}

                            {/* ReactFlow Canvas */}
                            <div
                                style={{
                                    height: "100%",
                                    width: "100%",
                                    position: "relative",
                                    zIndex: 1,
                                    pointerEvents: editMode === "graph" ? "auto" : "none",
                                    opacity: editMode === "graph" ? 1 : 0.6,
                                }}
                            >
                                <ReactFlow
                                    nodes={nodes}
                                    edges={styledEdges}
                                    onNodesChange={onNodesChangeSafe}
                                    onEdgesChange={onEdgesChangeSafe}
                                    onConnect={onConnect}
                                    fitView
                                    connectionMode={ConnectionMode.Loose}
                                    nodeTypes={nodeTypes}
                                    proOptions={{ hideAttribution: true }}
                                >
                                    <MiniMap />
                                    <Controls />
                                    <Background gap={16} />
                                </ReactFlow>
                            </div>
                        </div>
                    </Col>

                    {/* RIGHT: JSON EDITOR - Hidden in Graph Mode */}
                    {editMode === "json" && (
                        <Col span={10}>
                            <div
                                style={{
                                    display: "flex",
                                    flexDirection: "column",
                                    height: 600,
                                }}
                            >
                                <Input.TextArea
                                    value={jsonText}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        setJsonText(v);
                                        setIsDirty(true);
                                        
                                        // Live validation
                                        try {
                                            JSON.parse(v);
                                            setJsonErr(null);
                                        } catch (_) {
                                            // Error will be shown on sync
                                        }
                                    }}
                                    spellCheck={false}
                                    autoCorrect="off"
                                    autoCapitalize="off"
                                    autoComplete="off"
                                    style={{
                                        flex: 1,
                                        minHeight: 550,
                                        overflowY: "auto",
                                        resize: "none",
                                        padding: "10px 12px",
                                        borderRadius: 8,
                                        border: jsonErr
                                            ? "2px solid #ff4d4f"
                                            : "1px solid #d9d9d9",
                                        boxShadow: jsonErr
                                            ? "0 0 0 2px rgba(255,77,79,0.2)"
                                            : "none",
                                        fontSize: 13,
                                        lineHeight: 1.5,
                                        fontFamily: "'Fira Code', 'Consolas', monospace",
                                        backgroundColor: "white",
                                        cursor: "text",
                                        transition: "all 0.2s",
                                    }}
                                />
                            </div>
                        </Col>
                    )}
                </Row>

                {/* Task Palette Drawer */}
                <Drawer
                    title="Available Tasks"
                    placement="left"
                    open={isDrawerOpen}
                    onClose={() => setDrawerOpen(false)}
                    width={280}
                    styles={{ body: { padding: 12 } }}
                >
                    <Space direction="vertical" style={{ width: "100%" }} size="small">
                        {([...TASK_TYPES, "JOIN", "TERMINATE"] as TaskType[]).map((t) => (
                            <Button
                                key={t}
                                block
                                style={{
                                    textAlign: "left",
                                    fontWeight: 500,
                                    height: "auto",
                                    padding: "8px 16px",
                                }}
                                onClick={() => {
                                    onAddTask(t);
                                    setDrawerOpen(false);
                                }}
                                icon={typeIcons[t]}
                            >
                                {t}
                            </Button>
                        ))}
                    </Space>
                </Drawer>
            </Card>
        </Spin>
    );
}