// File: src/pages/WorkflowWorkbench.tsx
// ------------------------------------------------------------
// Pannello di avvio manuale dei workflow (simile al Workbench di Conductor).
// Utilizza Ant Design + Refine + Axios (api.ts).
// Struttura a 3 colonne: Run History | Form di esecuzione | Execution History.
// ------------------------------------------------------------

import React, { useState, useEffect } from "react";
import { Card, Form, Input, Button, Select, Typography, message, Space } from "antd";
import { api } from "../lib/api"; // tua istanza Axios centrale
import { useNavigation } from "@refinedev/core";
import { v4 as uuidv4 } from "uuid";

const { Text } = Typography;

const WorkflowWorkbench: React.FC = () => {
    const [form] = Form.useForm();
    const [workflows, setWorkflows] = useState<{ id: string; name: string; latestVersion: number }[]>([]);
    const [runHistory, setRunHistory] = useState<
        { id: string; name: string; status: string; startTime: string }[]
    >([]);
    const [selectedRun, setSelectedRun] = useState<any>(null);
    const [, setSelectedWorkflow] = useState<string | null>(null);
    const { show } = useNavigation();

    // ------------------------------------------------------------
    // FETCH dei workflow registrati (per il menu a tendina)
    // ------------------------------------------------------------
    const fetchWorkflows = async () => {
        try {
            const res = await api.get("/metadata/workflow");
            if (Array.isArray(res.data)) {
                // Raggruppa per nome e trova la versione più alta per ogni workflow
                const workflowMap = new Map<string, number>();
                res.data.forEach((w: any) => {
                    const currentMax = workflowMap.get(w.name) || 0;
                    if (w.version > currentMax) {
                        workflowMap.set(w.name, w.version);
                    }
                });
                
                const list = Array.from(workflowMap.entries()).map(([name, latestVersion]) => ({
                    id: name,
                    name,
                    latestVersion
                }));
                setWorkflows(list);
            }
        } catch (err) {
            console.error(err);
            message.error("Errore nel caricamento dei workflow registrati");
        }
    };

    useEffect(() => {
        fetchWorkflows();
    }, []);

    // ------------------------------------------------------------
    // GENERA un correlation ID casuale (simile a quello di Conductor)
    // ------------------------------------------------------------
    const generateCorrelationId = () => uuidv4().split("-")[0] + "-" + Math.random().toString(36).substring(2, 8);

    // Precompila il campo correlationId all'avvio
    useEffect(() => {
        form.setFieldValue("correlationId", generateCorrelationId());
    }, []);

    // ------------------------------------------------------------
    // VALIDAZIONE del JSON input/taskToDomain
    // ------------------------------------------------------------
    const parseJsonSafe = (value: string) => {
        if (!value) return {};
        try {
            return JSON.parse(value);
        } catch (err) {
            message.error("Formato JSON non valido");
            throw err;
        }
    };

    // ------------------------------------------------------------
    // AVVIO del workflow (POST /workflow/{name})
    // ------------------------------------------------------------
    const handleStart = async () => {
        try {
            const values = await form.validateFields();

            const name = values.workflowName;
            if (!name) {
                message.warning("Seleziona un workflow");
                return;
            }

            const input = parseJsonSafe(values.inputJson);
            const correlationId = values.correlationId;
            
            // Se non è specificata una versione, usa l'ultima disponibile
            let version = values.version;
            if (!version || version === "") {
                const workflow = workflows.find(w => w.name === name);
                version = workflow?.latestVersion;
            }

            // Costruisci l'URL con i query params per correlationId e version
            let url = `/workflow/${name}`;
            const params = new URLSearchParams();
            
            if (correlationId) {
                params.append("correlationId", correlationId);
            }
            if (version) {
                params.append("version", version.toString());
            }
            
            if (params.toString()) {
                url += `?${params.toString()}`;
            }

            // Il body della POST è direttamente l'input object
            const { data } = await api.post(url, input, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            // data = workflowId restituito da Conductor
            const run = {
                id: data,
                name,
                status: "RUNNING",
                startTime: new Date().toLocaleTimeString(),
            };

            setRunHistory((prev) => [run, ...prev]);
            message.success(`Workflow "${name}" avviato con ID: ${data}`);
        } catch (err: any) {
            console.error(err);
            message.error(`Errore nell'avvio del workflow: ${err.response?.data?.message || err.message}`);
        }
    };

    // ------------------------------------------------------------
    // MOSTRA DETTAGLI DI UNA RUN selezionata (Execution History)
    // ------------------------------------------------------------
    const handleSelectRun = async (id: string) => {
        try {
            const { data } = await api.get(`/workflow/${id}`);
            setSelectedRun(data);
            
            // DEBUG: Mostra l'input ricevuto da Conductor
            console.log("🔍 DEBUG - Workflow Execution Details:", data);
            console.log("🔍 DEBUG - Workflow Input:", data.input);
            console.log("🔍 DEBUG - Car Task Output:", data.tasks?.find((t: any) => t.referenceTaskName === 'car_ref')?.outputData);
        } catch (err) {
            message.error("Impossibile caricare i dettagli della run");
        }
    };

    // ------------------------------------------------------------
    // LAYOUT 3 colonne in stile Conductor
    // ------------------------------------------------------------
    return (
        <div style={{ display: "flex", gap: 24, padding: 16 }}>
            {/* ---------------- RUN HISTORY ---------------- */}
            <Card title="Run History" style={{ flex: 1, minWidth: 250 }}>
                {runHistory.length === 0 ? (
                    <Text type="secondary">Nessuna esecuzione avviata</Text>
                ) : (
                    runHistory.map((run) => (
                        <Card
                            key={run.id}
                            size="small"
                            style={{
                                marginBottom: 8,
                                cursor: "pointer",
                                border:
                                    selectedRun?.workflowId === run.id
                                        ? "2px solid #1890ff"
                                        : "1px solid #d9d9d9",
                            }}
                            onClick={() => handleSelectRun(run.id)}
                        >
                            <Space direction="vertical" size={0}>
                                <Text strong>{run.name}</Text>
                                <Text type="secondary">
                                    {run.startTime} — {run.status}
                                </Text>
                            </Space>
                        </Card>
                    ))
                )}
            </Card>

            {/* ---------------- WORKBENCH FORM ---------------- */}
            <Card title="Workflow Workbench" style={{ flex: 2 }}>
                <Form
                    layout="vertical"
                    form={form}
                    initialValues={{
                        inputJson: '{\n  "simulate_failure": false\n}',
                        taskToDomain: "{}",
                    }}
                >
                    <Form.Item
                        label="Workflow Name"
                        name="workflowName"
                        rules={[{ required: true, message: "Campo obbligatorio" }]}
                    >
                        <Select
                            placeholder="Select workflow"
                            options={workflows.map((w) => ({ 
                                label: `${w.name} (v${w.latestVersion})`, 
                                value: w.name 
                            }))}
                            showSearch
                            allowClear
                            onChange={(value) => {
                                setSelectedWorkflow(value);
                                const workflow = workflows.find(w => w.name === value);
                                if (workflow) {
                                    form.setFieldValue("version", workflow.latestVersion);
                                }
                            }}
                        />
                    </Form.Item>

                    <Form.Item label="Version" name="version">
                        <Input placeholder="Latest Version (auto)" />
                    </Form.Item>

                    <Form.Item label="Correlation ID" name="correlationId">
                        <Input
                            addonAfter={
                                <Button type="link" onClick={() => form.setFieldValue("correlationId", generateCorrelationId())}>
                                    Rigenera
                                </Button>
                            }
                        />
                    </Form.Item>

                    <Form.Item label="Input (JSON)" name="inputJson">
                        <Input.TextArea rows={6} placeholder='{"simulate_failure": true}' />
                    </Form.Item>

                    <Form.Item label="Task to Domain (JSON)" name="taskToDomain">
                        <Input.TextArea rows={4} />
                    </Form.Item>

                    <Form.Item>
                        <Space>
                            <Button type="primary" onClick={handleStart}>
                                Start Workflow
                            </Button>
                            <Button onClick={() => form.resetFields()}>Reset</Button>
                        </Space>
                    </Form.Item>
                </Form>
            </Card>

            {/* ---------------- EXECUTION HISTORY ---------------- */}
            <Card title="Execution History" style={{ flex: 1, minWidth: 250 }}>
                {selectedRun ? (
                    <>
                        <Text strong>ID:</Text>{" "}
                        <Typography.Link
                            onClick={() => show("executions", selectedRun.workflowId || selectedRun.id)}
                            style={{ wordBreak: "break-all", cursor: "pointer" }}
                        >
                            {selectedRun.workflowId || selectedRun.id}
                        </Typography.Link>

                        <br />
                        <Text strong>Status:</Text>{" "}
                        <Text type={selectedRun.status === "COMPLETED" ? "success" : selectedRun.status === "FAILED" ? "danger" : "warning"}>
                            {selectedRun.status}
                        </Text>
                        <br />
                        <Text strong>Version:</Text> {selectedRun.version}
                        <br />
                        <Text strong>Start Time:</Text>{" "}
                        {new Date(selectedRun.createTime).toLocaleTimeString()}
                        <br />
                        <Text strong>End Time:</Text>{" "}
                        {selectedRun.endTime ? new Date(selectedRun.endTime).toLocaleTimeString() : "-"}
                        <br /><br />
                        
                        <Text strong>Workflow Input:</Text>
                        <pre style={{ 
                            background: '#f5f5f5', 
                            padding: 8, 
                            borderRadius: 4, 
                            fontSize: 11,
                            maxHeight: 150,
                            overflow: 'auto'
                        }}>
                            {JSON.stringify(selectedRun.input, null, 2)}
                        </pre>
                        
                        {selectedRun.tasks && (
                            <>
                                <Text strong>Car Task Status:</Text>
                                <pre style={{ 
                                    background: '#f5f5f5', 
                                    padding: 8, 
                                    borderRadius: 4, 
                                    fontSize: 11,
                                    maxHeight: 150,
                                    overflow: 'auto'
                                }}>
                                    {JSON.stringify(
                                        selectedRun.tasks.find((t: any) => t.referenceTaskName === 'car_ref')?.outputData || {},
                                        null,
                                        2
                                    )}
                                </pre>
                            </>
                        )}
                    </>
                ) : (
                    <Text type="secondary">Nessuna run selezionata</Text>
                )}
            </Card>
        </div>
    );
};

export default WorkflowWorkbench;