import React, { useEffect, useState } from "react";
import { Table, Button, message } from "antd";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";

const EventHandlerList: React.FC = () => {
  const [handlers, setHandlers] = useState<any[]>([]);
  const navigate = useNavigate();

  const fetchHandlers = async () => {
    try {
      const res = await api.get("/event");
      setHandlers(res.data || []);
    } catch (err) {
      console.error(err);
      message.error("Errore nel caricamento degli Event Handlers");
    }
  };

  useEffect(() => {
    fetchHandlers();
  }, []);

  const columns = [
    {
      title: "Name",
      dataIndex: "name",
      render: (name: string) => (
        <a onClick={() => navigate(`/definitions/events/edit/${name}`)}>
          {name}
        </a>
      ),
    },
    { title: "Event", dataIndex: "event" },
    {
      title: "Active",
      dataIndex: "active",
      render: (val: boolean) => (val ? "Yes" : "No"),
    },
    { title: "Condition", dataIndex: "condition" },
    {
      title: "Actions",
      dataIndex: "actions",
      render: (arr: any[]) =>
        Array.isArray(arr)
          ? JSON.stringify(arr.map((a) => a.action || "unknown"))
          : "",
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16 }}>
        <h3>Event Handlers</h3>
        <Button
          type="primary"
          onClick={() => navigate("/definitions/events/new")}
        >
          + New Event Handler Definition
        </Button>
      </div>

      <Table
        rowKey="name"
        columns={columns}
        dataSource={handlers}
        pagination={{ pageSize: 10 }}
      />
    </div>
  );
};

export default EventHandlerList;
