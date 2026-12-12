.PHONY: dev run test benchmark build clean

dev:
	python run.py --dev

run:
	python run.py

test:
	python -m pytest -v

benchmark:
	python -m core.algorithms.benchmark

build:
	cd frontend && npm install && npm run build

clean:
	rm -rf data/placement.db frontend/dist
