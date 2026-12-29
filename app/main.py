from fastapi import FastAPI

from app.schemas.agent_input import AgentInput
from app.schemas.agent_output import AgentOutput
from app.agent.workflow import run_agent


app = FastAPI(
    title="Agricultural AI Agent",
    description="AI-powered agricultural diagnosis and advisory service",
    version="1.0.0",
)


# ROOT ENDPOINT
@app.get("/")
def root():
    return {
        "message": "Agricultural AI Agent API",
        "status": "running",
    }


# HEALTH CHECK
@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "ai-agent",
        "version": "1.0.0",
    }


# MEMBER 3 AGENT ENDPOINT
@app.post("/agent/assess", response_model=AgentOutput)
def assess_crop(input_data: AgentInput):
    result = run_agent(input_data)
    return result