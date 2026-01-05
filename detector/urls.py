from django.urls import path
from . import views

urlpatterns = [
    path('', views.index, name='teeth_index'),
    path('api/detect/', views.detect_api, name='teeth_detect_api'),
    path('api/capture/', views.capture_api, name='teeth_capture_api'),
    path('api/smile-design/', views.smile_design_api, name='teeth_smile_design_api'),
]
