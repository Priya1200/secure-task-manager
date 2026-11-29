# Secure Task Management System with Automated DevOps Pipeline

A secure, multi-user task manager built with Flask, together with a complete **DevOps automation pipeline**: every change is tested, security-scanned, built, integration-tested and deployed to Kubernetes automatically.

> The application is intentionally small. The goal of the project is to demonstrate real-world DevOps practice from source code to a running deployment: CI/CD with quality and security gates, containers, Kubernetes, safe release strategies, GitOps, secret management, disaster recovery, monitoring, logging, configuration management and infrastructure as code.

**Contents:**
[Application](#the-application) ·
[Architecture](#architecture) ·
[Tech stack](#tech-stack) ·
[Pipeline](#pipeline-stages) ·
[Release strategies](#deployment-strategies) ·
[Secrets and DR](#secret-management-and-disaster-recovery) ·
[Monitoring and testing](#monitoring-logging-and-testing) ·
[Ansible and Terraform](#configuration-management-and-infrastructure-as-code) ·
[Repository structure](#repository-structure) ·
[Getting started](#getting-started) ·
[Status](#project-status) ·
[Limitations](#limitations)

---

## Why This Project

- Built for a **DevOps & Automation** course, where the evaluation focuses on the pipeline, not the product.
- The security layer (password hashing, CSRF protection, access control, security headers) is built and tested. Login auditing and failed-attempt logging are planned, and connect to a parallel **AI in Cybersecurity** course, since those logs are a natural input for an anomaly-detection model.
- The application uses **SQLite** to keep the focus on the pipeline. Moving to a managed PostgreSQL database (Supabase) is the planned next step, and is what would allow running several replicas.

---

## The Application

The application lives in [`taskmanager/`](taskmanager/). Users register, log in and keep a **private** task list: create tasks, mark them done, delete them.

| Area | Detail |
|---|---|
| Accounts | Register, log in, log out; passwords are stored only as scrypt hashes |
| Tasks | Create, list, done / undo, delete; each user sees and changes only their own tasks |
| Server | gunicorn inside a non-root container; `/health` endpoint for probes |
| Database | SQLite through SQLAlchemy, on a persistent volume in Kubernetes |

### Security built into the application

Each control below is covered by an automated test.

| Threat | Control |
|---|---|
| Password theft | Only password hashes are stored |
| SQL injection | ORM with parameterized queries |
| Cross-site scripting (XSS) | Template auto-escaping: `<script>` in a task title is shown as plain text |
| Cross-site request forgery (CSRF) | CSRF token on every form (Flask-WTF); a POST without it returns 400 |
| Access to another user's data (IDOR) | Every task is checked against its owner; other users get 404 |
| User discovery | Same message and same timing for a wrong password and an unknown user |
| Session attacks | Session reset on login; HttpOnly and SameSite cookies |
| Clickjacking and sniffing | CSP, X-Frame-Options, X-Content-Type-Options and Referrer-Policy headers |
| Oversized requests | 16 KB request limit and password length limit |
| Hard-coded secrets | `SECRET_KEY` comes only from the environment; the app refuses to start without it |

### Tests

| Type | Count | Notes |
|---|---|---|
| Unit tests | 32 | 99% coverage; the pipeline fails below 80% |
| Integration tests | 9 | Run over HTTP against the built container: register, login, tasks, CSRF, XSS, user isolation |

---

## Architecture

```mermaid
flowchart LR
    Dev([Developer]) -->|git push| GH[(GitHub<br/>source of truth)]
    GH --> Jenkins

    subgraph CI["Jenkins pipeline (taskmanager/Jenkinsfile)"]
        direction TB
        Jenkins[Checkout] --> UT[Unit tests<br/>80% coverage gate]
        UT --> SEC[Security scan<br/>pip-audit, Bandit,<br/>Gitleaks, Trivy]
        SEC --> BLD[Build image]
        BLD --> IT[Integration tests<br/>over HTTP]
        IT --> DEP[Deploy]
        DEP --> SMK[Smoke test]
    end

    DEP --> SVC

    subgraph K8S["Kubernetes (Minikube)"]
        direction TB
        SVC[Service] --> POD[Deployment: Task Manager<br/>non-root, health probes]
        POD --- PVC[(PersistentVolume<br/>SQLite data)]
        SECRET[[Kubernetes Secret<br/>SECRET_KEY]] -.-> POD
    end
```

**In one line:** code is pushed to GitHub, Jenkins runs the tests and security gates, the image is built and integration-tested, and Kubernetes runs it with its secret key supplied from a Kubernetes Secret, never from Git.

Around the pipeline: GitOps with Argo CD, blue-green and canary releases, HashiCorp Vault, disaster recovery, Prometheus with Grafana, ELK logging, Ansible and Terraform.

---

## Tech Stack

| Layer | Tool | Purpose |
|---|---|---|
| Source control | Git / GitHub | Version history and collaboration |
| CI/CD | Jenkins | Automated test, scan, build and deploy |
| Containerization | Docker | Portable, hardened (non-root) image |
| Orchestration | Kubernetes (Minikube) | Runs, updates and heals the application |
| GitOps | Argo CD | Pull-based delivery with self-heal and prune |
| Secret management | HashiCorp Vault | Central secret store with policies, rotation and revocation |
| Configuration management | Ansible | Idempotent environment setup |
| Infrastructure as Code | Terraform | Declarative, scalable infrastructure |
| Monitoring and logging | Prometheus, Grafana, ELK | Metrics dashboards and centralized logs |
| Security scanning | pip-audit, Bandit, Gitleaks, Trivy | Dependencies, code, secrets, container image |
| Application | Python (Flask), gunicorn | Web application and production server |
| Database | SQLite (SQLAlchemy) | Data store; PostgreSQL (Supabase) planned |

---

## Pipeline Stages

The application pipeline is [`taskmanager/Jenkinsfile`](taskmanager/Jenkinsfile).

| # | Stage | What it does |
|---|---|---|
| 1 | Checkout | Pulls the latest code from GitHub |
| 2 | Unit Tests + Coverage Gate | Runs pytest in a container; the build fails below 80% coverage |
| 3 | Security Scan (DevSecOps) | Runs `taskmanager/security/scan.sh`: pip-audit (dependencies), Bandit (code), Gitleaks (secrets), Trivy (image). Any finding blocks the build |
| 4 | Build | Builds the Docker image and loads it into Minikube |
| 5 | Integration Tests (gate) | Starts the built image and tests it over HTTP like a real user |
| 6 | Deploy to Kubernetes | Creates the secret key once, applies the manifest, rolling restart, waits for the rollout |
| 7 | Smoke Test | Calls `/health` inside the running pod |

**The gates were proven to work.** Trivy found CVE-2026-124851 (HIGH) in the Debian library `libzstd1`, which was fixed in the Dockerfile, and a deliberately failing test stopped the build at the unit-test stage.

The original lab pipeline (root `Jenkinsfile`, `docker-practice/`) uses SCM polling (`pollSCM('H/5 * * * *')`) instead of a webhook, because Jenkins runs on a local VM without a public URL. It is kept unchanged as evidence for the earlier labs.

---

## Deployment Strategies

| Strategy | How it was built | Measured result |
|---|---|---|
| Rolling update and rollback | Kubernetes Deployment, scaled 3 to 5 to 2 replicas | New pods become Ready before old ones stop; `kubectl rollout undo` reverts a bad update |
| Blue-green | Two environments behind one Service; changing the selector moves all traffic | 176 requests during the switch, 0 failed |
| Canary with analysis | 25% then 50% of traffic to the new version; error rate (limit 5%) and latency (limit 3x stable) checked at each step | Good release promoted in 35 s; 28% error release rolled back in 9 s; 400 ms slow release rolled back in 20 s |
| GitOps (Argo CD) | Git is the source of truth; self-heal and prune enabled | Git change live in about 4 s; manual change reverted in about 9 s; deleted file pruned, `git revert` restored it |

The real application runs as **one replica on a persistent volume**, because SQLite is a single file. Users and tasks survived deleting the pod. Scaling to several replicas requires PostgreSQL.

---

## Secret Management and Disaster Recovery

### Secrets (HashiCorp Vault)

| Check | Result |
|---|---|
| Read the secret with a limited token (read one path, 72 h lifetime) | Allowed |
| Write, or read another path, with the same token | 403 permission denied |
| Token stored in Jenkins credentials and printed in a log | Shown as `****` |
| Rotate the secret (version 1 to 2) | Pod used the new value, no code change |
| Revoke a token and use it again | 403 permission denied |
| Gitleaks scan of the repository | No leaks found |

The application's `SECRET_KEY` is a Kubernetes Secret created once by the pipeline, never stored in Git. Known gaps, covered in the reports: a Kubernetes Secret is only base64-encoded, and Vault ran in dev mode (in memory).

### Disaster recovery

| Measure | Result |
|---|---|
| Backups (`dr/backup.sh`) | Checksummed, every 30 minutes, so RPO is 30 minutes |
| Restore (`dr/restore.sh`) | Application recovered in 27 seconds (RTO) |
| Replica failure | Recovered in about 1 second through Service failover |

---

## Monitoring, Logging and Testing

| Area | Tools | What it shows |
|---|---|---|
| Monitoring | Prometheus, Node Exporter, Grafana | Live host CPU, memory, disk and network metrics (dashboard ID 1860) |
| Centralized logging | Logstash, Elasticsearch, Kibana (ELK 8.11.3) | Request logs parsed with grok into fields and charted in Kibana |
| DevSecOps | pip-audit, Bandit, Gitleaks, Trivy | Findings fixed; hardened image runs as a non-root user |
| Feature flags | `docker-practice/config/flags.json` | Features toggled at runtime with no redeploy; safe defaults on a missing or corrupt file |
| UI testing | Selenium (headless Chromium) | 6 browser checks with flags on and off |
| Load testing | Locust | 50 users: 45.66 req/s, p95 35 ms. 300 users: 260.15 req/s, p95 100 ms. 0 failures |
| Quality gates | pytest-cov, integration tests | 97.30% coverage on the lab app; a deliberate failure stopped the build in 45 s |

---

## Configuration Management and Infrastructure as Code

- **Ansible** (`ansible/playbook.yml`): installs and configures a web server and deploys a sample page. It is idempotent: the second run reports `changed=0`.
- **Terraform** (`terraform/main.tf`): provisions a set of containers from the project's Docker image; the number of containers is controlled by one `count` variable, so the infrastructure can be planned, applied, scaled and destroyed cleanly.

---

## Repository Structure

```
secure-task-manager/
├── taskmanager/                 THE APPLICATION
│   ├── app/                       Flask app factory, models, routes, templates
│   ├── tests/                     32 unit tests
│   ├── integration_tests/         9 HTTP tests against the built container
│   ├── security/scan.sh           DevSecOps gate for this application
│   ├── k8s/taskmanager.yaml       Deployment, PersistentVolumeClaim, Service
│   ├── Dockerfile                 gunicorn, non-root user
│   └── Jenkinsfile                Pipeline for the application
├── Jenkinsfile                  Original lab pipeline (sample app)
├── docker-practice/             Lab sample app: hardened Dockerfile, feature flags, tests
├── docker-storage-network/      Storage and networking experiment notes
├── k8s/                         Lab Kubernetes manifest
├── security/                    Lab DevSecOps gate
├── monitoring/                  Prometheus, Node Exporter, Grafana (docker-compose)
├── logging/                     ELK stack, Logstash pipeline, log generator
├── selenium-tests/              Browser UI tests
├── load-tests/                  Locust load test
├── dr/                          Disaster recovery: backup.sh, restore.sh
├── bluegreen/                   Blue-green deployment and switch script
├── canary/                      Canary traffic split; analysis/ has the automatic gates and rollback
├── gitops/                      Argo CD application and desired state
├── secrets/                     Vault to Kubernetes secret sync and its Jenkins pipeline
├── ansible/                     inventory.ini, playbook.yml
└── terraform/                   main.tf (Docker provider)
```

---

## Getting Started

```bash
# Clone the repository
git clone https://github.com/Priya1200/secure-task-manager.git
cd secure-task-manager/taskmanager

# Run the tests, then the application locally
python3 -m venv ~/tm-venv && . ~/tm-venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest -q tests --cov=app
export SECRET_KEY=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
python wsgi.py                          # open http://localhost:5000

# Build and run the image
docker build -t taskmanager:1.0 .
docker run -d -p 5000:5000 -e SECRET_KEY="$SECRET_KEY" --name taskmanager taskmanager:1.0

# Deploy to Minikube (the Jenkins pipeline does this automatically)
minikube start --driver=docker
kubectl create namespace taskmanager
kubectl -n taskmanager create secret generic taskmanager-secrets --from-literal=secret_key="$SECRET_KEY"
kubectl apply -f k8s/taskmanager.yaml
kubectl -n taskmanager port-forward svc/taskmanager 8081:80     # open http://localhost:8081

# Ansible and Terraform
cd ../ansible && ansible-playbook -i inventory.ini playbook.yml
cd ../terraform && terraform init && terraform apply -auto-approve
```

---

## Project Status

The application and the pipeline around it are complete and working end to end.

| Area | Status |
|---|---|
| Git workflow, Jenkins CI/CD, Docker, Kubernetes | Done |
| Quality gates (coverage threshold, integration tests) | Done |
| DevSecOps security gate | Done |
| Blue-green and canary deployments with automatic rollback | Done |
| GitOps with Argo CD | Done |
| Secret management with HashiCorp Vault | Done |
| Disaster recovery (backup, restore, failover) | Done |
| Monitoring (Prometheus, Grafana) and logging (ELK) | Done |
| Ansible and Terraform | Done |
| Feature flags, Selenium UI tests, Locust load tests | Done |
| Application: registration, login, private tasks, security hardening | Done |
| Audit logging of failed logins and login rate limiting | Planned |
| PostgreSQL (Supabase) so the application can run several replicas | Planned |
| Live cloud deployment | Planned |

---

## Limitations

- Everything runs on a single-node Minikube cluster in a 4 GB virtual machine, so results show behaviour and relative timing, not production performance.
- SQLite means the application runs one replica; scaling out needs a database server such as PostgreSQL.
- Vault ran in dev mode (in memory, no TLS); production needs TLS, a storage backend, unsealing and AppRole or Kubernetes authentication.
- A Kubernetes Secret is only base64-encoded; production should add encryption at rest, RBAC and Sealed or External Secrets.
- Backups are stored on the same virtual machine and must be copied off-site to survive losing it.
- The canary traffic split follows the pod ratio; real tools such as Argo Rollouts or Istio give exact weights and sticky users.

---

## Author

**Priya**, DevOps & Automation coursework
