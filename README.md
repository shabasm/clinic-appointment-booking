# Clinic Appointment Booking

Two microservices (doctor-service on Flask and PostgreSQL, appointment-service on Express and MySQL) running on a local kind cluster.

Commands are for PowerShell. Requires Docker Desktop (running), kind, kubectl, Terraform and Git.

## Get the code

```powershell
git clone <your-repo-url>
cd clinic-appointment-booking
```

Run every command below from this folder.

## Build

```powershell
docker build -t doctor-service:1.0 ./doctor-service
docker build -t appointment-service:1.0 ./appointment-service
kind create cluster --name clinic
kind load docker-image doctor-service:1.0 appointment-service:1.0 --name clinic
```

## Terraform

Creates the `clinic` namespace, the ConfigMap and the Secret.

```powershell
# Copy only the first time: running it again overwrites your passwords
Copy-Item terraform/local/terraform.tfvars.example terraform/local/terraform.tfvars
# Set real passwords in terraform/local/terraform.tfvars
terraform -chdir=terraform/local init
terraform -chdir=terraform/local apply
```

## Deploy

The schema ConfigMaps are loaded into the databases on their first start. If a command says a ConfigMap already exists, that is fine.

```powershell
kubectl config use-context kind-clinic
kubectl create configmap postgres-schema -n clinic --from-file=db/postgres.sql
kubectl create configmap mysql-schema -n clinic --from-file=db/mysql.sql
kubectl apply -f k8s/
kubectl wait --for=condition=Available deployment --all -n clinic --timeout=300s
```

## Access

Run each `port-forward` in its own PowerShell terminal and keep it open.

```powershell
kubectl port-forward -n clinic service/doctor-service 8000:8000
```

```powershell
kubectl port-forward -n clinic service/appointment-service 3000:3000
```

Pages: `http://localhost:8000/static/index.html` (doctors) and `http://localhost:3000/` (appointments).

## Update After Code Changes

The cluster keeps its own copy of each image. After changing code, rebuild, load the image into the cluster, and restart the pods. Use the service you changed, or both.

```powershell
docker build -t doctor-service:1.0 ./doctor-service
docker build -t appointment-service:1.0 ./appointment-service
kind load docker-image doctor-service:1.0 appointment-service:1.0 --name clinic
kubectl rollout restart deployment/doctor-service deployment/appointment-service -n clinic
kubectl rollout status deployment/doctor-service -n clinic
kubectl rollout status deployment/appointment-service -n clinic
```

The `port-forward` commands stop when the pods are replaced. Run them again.

## Evidence

```powershell
New-Item -ItemType Directory -Force evidence
kubectl get all,pvc -n clinic | Out-File -Encoding utf8 evidence/kubectl-get-all.txt
```

Test results are in `evidence/test-results.md`.

## Start Again (already set up)

Start Docker Desktop first.

```powershell
docker start clinic-control-plane
kubectl config use-context kind-clinic
kubectl get pods -n clinic
```

When the pods are `Running` and ready, run the commands in **Access**.

## Stop

Press `Ctrl + C` in each `port-forward` terminal, then:

```powershell
docker stop clinic-control-plane
```

Quit Docker Desktop and type `exit` to close each terminal.

## Delete Everything

This removes the cluster and the database data inside it.

```powershell
kind delete cluster --name clinic
```