document.addEventListener("DOMContentLoaded", () => {
  fetch("images/products/products.json")
    .then(res => res.json())
    .then(images => {
      const track = document.getElementById("sliderTrack");
      if (!track) return;

      images.forEach(file => {
        const img = document.createElement("img");
          img.src = `images/products/${file}`;
        img.alt = "Product image";
        track.appendChild(img);
      });

      // duplicate for seamless scroll
      track.innerHTML += track.innerHTML;
    })
    .catch(err => console.error("Image load error:", err));

  const products = [
    {
      name: "PVC Pipe 1 Inch",
      image: "images/product1.jpg",
      description: "Durable high-pressure PVC pipe",
      price: "KES 500"
    },
    {
      name: "PVC Pipe 2 Inch",
      image: "images/product2.jpg",
      description: "Heavy-duty plumbing pipe",
      price: "KES 700"
    },
    {
      name: "Water Tap",
      image: "images/product3.jpg",
      description: "Chrome finish water tap",
      price: "KES 900"
    },
    {
      name: "Shower Head",
      image: "images/product4.jpg",
      description: "High pressure shower head",
      price: "KES 1,200"
    }
  ];

  const productList = document.getElementById("productList");

  products.forEach(product => {
    const card = document.createElement("div");
    card.className = "product-item";

    card.innerHTML = `
      <img src="${product.image}" alt="${product.name}">
      <h3>${product.name}</h3>
      <p>${product.description}</p>
      <p class="price">${product.price}</p>
    `;

    productList.appendChild(card);
  });
});
