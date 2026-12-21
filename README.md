## Build

```powershell
docker build -t doctor-service:1.0 ./doctor-service
docker build -t appointment-service:1.0 ./appointment-service
kind create cluster --name clinic
kind load docker-image doctor-service:1.0 appointment-service:1.0 --name clinic
```

## Terraform

```powershell
Copy-Item terraform/local/terraform.tfvars.example terraform/local/terraform.tfvars
   # set real passwords in terraform.tfvars (.env)
terraform -chdir=terraform/local init
terraform -chdir=terraform/local apply
```

## Deploy

```powershell
kubectl create configmap postgres-schema -n clinic --from-file=db/postgres.sql
kubectl create configmap mysql-schema -n clinic --from-file=db/mysql.sql
kubectl apply -f k8s/
kubectl wait --for=condition=Available deployment --all -n clinic --timeout=300s
```

## Access

Run each in its own cmd.

```powershell
kubectl port-forward -n clinic service/doctor-service 8000:8000
kubectl port-forward -n clinic service/appointment-service 3000:3000
```
