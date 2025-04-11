
export async function fetchProducts() {
  const response = await fetch(`http://localhost:3000/api/v1/product`);
  if (!response.ok) throw new Error('Failed to fetch products');
  return response.json();
}

export async function fetchProductions() {
  const response = await fetch(`http://localhost:3000/api/v1/production`);
  if (!response.ok) throw new Error('Failed to fetch productions');
  return response.json();
}

export async function fetchProductProductions() {
  const response = await fetch(`http://localhost:3000/api/v1/productproduction`);
  if (!response.ok) throw new Error('Failed to fetch product productions');
  return response.json();
}

export async function fetchFilteredProductions(filter: string) {
  const response = await fetch(`http://localhost:3000/api/v1/production/filter/${filter}`);
  if (!response.ok) throw new Error('Failed to fetch filtered productions');
  return response.json();
}

export async function saveProductProduction(data: any) {
  const response = await fetch(`http://localhost:3000/api/v1/productproduction/saveProductProduction`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Failed to save product production');
  return response.json();
}