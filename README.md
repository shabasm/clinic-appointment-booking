## Build

```powershell
docker build -t doctor-service:1.0 ./doctor-service
docker build -t appointment-service:1.0 ./appointment-service
kind create cluster --name clinic
kind load docker-image doctor-service:1.0 appointment-service:1.0 --name clinic
```

## Terraform

```powershell
# Copy only the first time: running it again overwrites your passwords
Copy-Item terraform/local/terraform.tfvars.example terraform/local/terraform.tfvars
# Set real passwords in terraform/local/terraform.tfvars
terraform -chdir=terraform/local init
terraform -chdir=terraform/local apply
```

## Deploy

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