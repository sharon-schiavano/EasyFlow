import React, { useEffect, useState } from "react";
import { Card, Table, Button, Space, message, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";

const TaskDefinitionList: React.FC = () => {
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const fetchTasks = async () => {
    setLoading(true);
    try {
      const res = await api.get("/metadata/taskdefs");
      setTasks(res.data || []);
    } catch (err) {
      message.error("Errore nel caricamento dei task");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, []);

  const columns = [
    {
      title: "Name",
      dataIndex: "name",
      render: (text: string, record: any) => (
        <Typography.Link
          onClick={() => navigate(`/definitions/tasks/edit/${record.name}`)}
        >
          {text}
        </Typography.Link>
      ),
    },
    
    { title: "Description", dataIndex: "description", key: "description" },
    { title: "Retry Count", dataIndex: "retryCount", key: "retryCount" },
    { title: "Timeout Policy", dataIndex: "timeoutPolicy", key: "timeoutPolicy" },
    {
      title: "Actions",
      key: "actions",
      render: (_: any, record: any) => (
        <Space>
          <Button size="small" onClick={() => navigate(`/definitions/tasks/edit/${record.name}`)}>
            Edit
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="Task Definitions"
      extra={
        <Button type="primary" onClick={() => navigate("/definitions/tasks/new")}>
          + New Task Definition
        </Button>
      }
    >
      <Table
        dataSource={tasks}
        columns={columns}
        rowKey="name"
        loading={loading}
        pagination={{ pageSize: 10 }}
      />
    </Card>
  );
};

export default TaskDefinitionList;
