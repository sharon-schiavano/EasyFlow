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

const { Title, Text, Link } = Typography;

const WorkflowWorkbench: React.FC = () => {
    const [form] = Form.useForm();
    const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>([]);
    const [runHistory, setRunHistory] = useState<
        { id: string; name: string; status: string; startTime: string }[]
    >([]);
    const [selectedRun, setSelectedRun] = useState<any>(null);
    const { show } = useNavigation(); // refine navigation helper

    // ------------------------------------------------------------
    // FETCH dei workflow registrati (per il menu a tendina)
    // ------------------------------------------------------------
    const fetchWorkflows = async () => {
        try {
            const res = await api.get("/metadata/workflow");
            const list = Array.isArray(res.data)
                ? [...new Set(res.data.map((w: any) => w.name))].map((n) => ({ id: n, name: n }))
                : [];
            setWorkflows(list);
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
            const taskToDomain = values.taskToDomain ? parseJsonSafe(values.taskToDomain) : {};
            const correlationId = values.correlationId;

            const payload = {
                name,
                version: values.version || 1,
                input,
                correlationId,
                taskToDomain,
            };

            const { data } = await api.post(`/workflow/${name}`, payload);

            // data = workflowId restituito da Conductor
            const run = {
                id: data,
                name,
                status: "RUNNING",
                startTime: new Date().toLocaleTimeString(),
            };

            setRunHistory((prev) => [run, ...prev]);
            message.success(`Workflow "${name}" avviato`);
            go({ to: `/executions/${data}` });
        } catch (err: any) {
            console.error(err);
            message.error("Errore nell'avvio del workflow");
        }
    };

    // ------------------------------------------------------------
    // MOSTRA DETTAGLI DI UNA RUN selezionata (Execution History)
    // ------------------------------------------------------------
    const handleSelectRun = async (id: string) => {
        try {
            const { data } = await api.get(`/workflow/${id}`);
            setSelectedRun(data);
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
                        version: 1,
                        inputJson: "{\n  \n}",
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
                            options={workflows.map((w) => ({ label: w.name, value: w.name }))}
                            showSearch
                            allowClear
                        />
                    </Form.Item>

                    <Form.Item label="Version" name="version">
                        <Input placeholder="Latest Version" />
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
                        <Input.TextArea rows={6} />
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
                        <Text type={selectedRun.status === "COMPLETED" ? "success" : "warning"}>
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
                    </>
                ) : (
                    <Text type="secondary">Nessuna run selezionata</Text>
                )}
            </Card>
        </div>
    );
};

export default WorkflowWorkbench;
function go(arg0: { to: string; }) {
    throw new Error("Function not implemented.");
}

