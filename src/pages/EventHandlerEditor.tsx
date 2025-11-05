import React, { useEffect, useState } from "react";
import { Card, Button, Space, message } from "antd";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";

const EventHandlerEditor: React.FC = () => {
  const [json, setJson] = useState("");
  const [original, setOriginal] = useState("");
  const navigate = useNavigate();
  const { name } = useParams();

  const isEdit = !!name;

  const fetchHandler = async () => {
    try {
      const res = await api.get(`/event/${name}`);
      const data = JSON.stringify(res.data, null, 2);
      setJson(data);
      setOriginal(data);
    } catch (err) {
      message.error("Errore nel caricamento dell'Event Handler");
    }
  };

  useEffect(() => {
    if (isEdit) fetchHandler();
    else {
      const baseTemplate = {
        name: "",
        event: "event_type:event_location",
        condition: "boolean condition",
        actions: [{ action: "start_workflow", start_workflow: {} }],
        active: true,
      };
      setJson(JSON.stringify(baseTemplate, null, 2));
    }
  }, [name]);

  const handleSave = () => {
    try {
      const parsed = JSON.parse(json);
      sessionStorage.setItem("event_old", original);
      sessionStorage.setItem("event_new", JSON.stringify(parsed, null, 2));
      sessionStorage.setItem("event_name", parsed.name || "new_event");

      navigate("/definitions/events/review");
    } catch (err) {
      message.error("JSON non valido");
    }
  };

  return (
    <Card
      title={isEdit ? `Edit Event Handler: ${name}` : "Create New Event Handler"}
      extra={
        <Space>
          <Button type="primary" onClick={handleSave}>
            Save
          </Button>
          <Button onClick={() => navigate(-1)}>Cancel</Button>
        </Space>
      }
    >
      <textarea
        value={json}
        onChange={(e) => setJson(e.target.value)}
        style={{
          width: "100%",
          height: "70vh",
          fontFamily: "monospace",
          fontSize: 14,
          padding: 10,
          borderRadius: 6,
          border: "1px solid #ddd",
        }}
      />
    </Card>
  );
};

export default EventHandlerEditor;
