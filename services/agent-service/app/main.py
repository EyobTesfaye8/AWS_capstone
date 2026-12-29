import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.agent.workflow import run_agent, run_specialist_chat
from app.schemas.agent_input import AgentChatInput, AgentInput
from app.schemas.agent_output import AgentChatOutput, AgentOutput

app = FastAPI(
    title="Agricultural AI Agent",
    description="LangGraph AI agent with RAG tool-calling, Amazon Bedrock support, safety guardrails, and direct Specialist chat.",
    version="1.1.0",
)

cors_raw = os.getenv("CORS_ORIGINS", "*").strip()
origins = ["*"] if cors_raw == "*" else [o.strip() for o in cors_raw.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=(origins != ["*"]),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {
        "message": "Agricultural AI Agent API",
        "status": "running",
        "version": "1.1.0",
        "provider": os.getenv("AGENT_LLM_PROVIDER", "rag"),
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "ai-agent",
        "version": "1.1.0",
        "provider": os.getenv("AGENT_LLM_PROVIDER", "rag"),
        "rag_service_url": os.getenv("RAG_SERVICE_URL", "https://13-51-237-3.sslip.io"),
    }


@app.post("/agent/assess", response_model=AgentOutput)
def assess_crop(input_data: AgentInput):
    return run_agent(input_data)


@app.post("/agent/chat", response_model=AgentChatOutput)
def specialist_chat(input_data: AgentChatInput):
    return run_specialist_chat(input_data)
